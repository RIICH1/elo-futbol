package com.elofutbol.plugins

import android.content.Context
import android.util.Log
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.Dispatcher
import okhttp3.Headers
import okhttp3.HttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import org.jsoup.Jsoup
import org.jsoup.nodes.Document
import org.jsoup.nodes.Element
import java.io.IOException
import java.security.MessageDigest
import java.text.Normalizer
import java.util.concurrent.TimeUnit
import kotlin.random.Random

/**
 * Plugin nativo de Capacitor: scraping de Transfermarkt (solo Android).
 *
 * Devuelve la lista de jugadores argentinos de la búsqueda guardada
 * de Transfermarkt (detailsuche), paginada:
 *   { data: { players: [...], total, scrapedAt }, fromCache, stale, error?, timestamp }
 *
 * Reglas anti-bloqueo (AWS WAF / rate limiting):
 *  - Headers de navegador de escritorio + Accept-Language es-AR.
 *  - CookieJar en memoria: conserva sesión entre páginas, como un navegador.
 *  - Concurrencia 1 estricta: Dispatcher con maxRequests=1 y loop secuencial.
 *  - Delay aleatorio de 4-8 s entre páginas (corrutinas, no bloquea la UI).
 *  - Tope MAX_PAGES: nunca martillea con paginación infinita.
 *  - HTTP 403 / 429 / captcha => corta YA, sin reintentos, y sirve caché.
 *
 * Caché nativa: SharedPreferences con TTL de 24 h.
 * Si el scraping falla, se sirve la caché aunque esté vencida (stale=true),
 * porque datos viejos son mejores que una pantalla vacía.
 */
@CapacitorPlugin(name = "TransfermarktScraper")
class TransfermarktScraperPlugin : Plugin() {

    companion object {
        private const val TAG = "TransfermarktScraper"

        private const val BASE_URL = "https://www.transfermarkt.com.ar"

        // Búsqueda guardada de jugadores argentinos (detailsuche).
        // Reemplaza al ranking wertvollstespieler?land_id=9, que en el
        // celular devolvía 404. La paginación es por path: /page/2, /page/3…
        // (la página 1 es la URL base, sin segmento /page/).
        private const val SEARCH_URL = "/detailsuche/spielerdetail/suche/66445759"

        private const val PREFS_NAME = "elo_futbol_transfermarkt_cache"
        private const val CACHE_KEY = "ranking"
        private const val CACHE_TS_KEY = "ranking_ts"
        private const val STATS_CACHE_PREFIX = "stats_"
        private const val STATS_CACHE_TS_PREFIX = "stats_ts_"

        private const val UNKNOWN_NATIONALITY = "Desconocida"

        /** TTL de caché: 24 horas. Dentro de ese plazo no se toca la red. */
        const val CACHE_TTL_MS = 24L * 60 * 60 * 1000

        private const val MIN_DELAY_MS = 4_000L
        private const val MAX_DELAY_MS = 8_000L
        private const val MAX_PAGES = 10
        private const val TIMEOUT_S = 30L
    }

    /** Se lanza ante 403/429/captcha: corta el scraping, sin reintentos. */
    private class BlockedException(message: String) : Exception(message)

    /**
     * HTTP 404 de Transfermarkt: la URL ya no existe (ruta vencida o página
     * fuera de rango). En la página 1 es error fatal; arrancada la paginación
     * se interpreta como fin de la lista y se conservan los jugadores ya
     * obtenidos (ver scrapeRanking).
     */
    private class NotFoundException(message: String) : Exception(message)

    /** Índices de columna de la tabla de rendimiento (null = no detectado). */
    private data class StatsColumns(
        val competition: Int = 0,
        val matches: Int? = null,
        val goals: Int? = null,
        val assists: Int? = null,
        val minutes: Int? = null,
    )

    /** Alias es/de/en de los encabezados de la tabla de rendimiento. */
    private val statsHeaderAliases: Map<String, List<String>> = linkedMapOf(
        "competition" to listOf("competicion", "wettbewerb", "competition", "torneo"),
        "matches" to listOf("partidos jugados", "partidos", "spiele", "matches", "pj", "sp"),
        "goals" to listOf("goles", "tore", "goals", "tor"),
        "assists" to listOf("asistencias", "vorlagen", "assists", "vorl"),
        "minutes" to listOf("minutos jugados", "minutos", "minuten", "minutes", "min"),
    )

    private val cookieJar = InMemoryCookieJar()

    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .cookieJar(cookieJar)
            // Concurrencia 1 también a nivel dispatcher: una sola petición viva.
            .dispatcher(Dispatcher().apply {
                maxRequests = 1
                maxRequestsPerHost = 1
            })
            .connectTimeout(TIMEOUT_S, TimeUnit.SECONDS)
            .readTimeout(TIMEOUT_S, TimeUnit.SECONDS)
            .writeTimeout(TIMEOUT_S, TimeUnit.SECONDS)
            // Redirects seguídos como un navegador (TM redirige a su dominio
            // canónico). Un 403/429 final se detecta igual tras la cadena.
            .followRedirects(true)
            .followSslRedirects(true)
            .build()
    }

    private val headers: Headers by lazy {
        Headers.Builder()
            .add("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36")
            .add("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8")
            .add("Accept-Language", "es-AR,es;q=0.9,en;q=0.8")
            .add("Accept-Encoding", "gzip, deflate, br")
            .add("Connection", "keep-alive")
            .add("Upgrade-Insecure-Requests", "1")
            .add("Sec-Fetch-Dest", "document")
            .add("Sec-Fetch-Mode", "navigate")
            .add("Sec-Fetch-Site", "none")
            .add("Sec-Fetch-User", "?1")
            .add("Cache-Control", "max-age=0")
            .build()
    }

    // ------------------------------------------------------------------
    // API expuesta a TypeScript
    // ------------------------------------------------------------------

    /**
     * @param options.forceRefresh true => ignora la caché fresca y re-scrapea
     *                             (igual sirve caché si TM bloquea).
     */
    @PluginMethod
    fun getRanking(call: PluginCall) {
        val forceRefresh = call.getBoolean("forceRefresh", false) == true

        // 1) Caché fresca => respuesta inmediata, cero red.
        if (!forceRefresh) {
            readCache(maxAgeMs = CACHE_TTL_MS)?.let { cached ->
                Log.d(TAG, "Caché fresca: se sirve sin tocar la red")
                call.resolve(buildResponse(cached, fromCache = true, stale = false))
                return
            }
        }

        // 2) Scraping en fondo (IO), secuencial, con delays aleatorios.
        val scope = CoroutineScope(
            Dispatchers.IO + CoroutineExceptionHandler { _, e ->
                Log.e(TAG, "Excepción no capturada en coroutine", e)
            }
        )

        scope.launch {
            try {
                val data = scrapeRanking()
                saveCache(data)
                withContext(Dispatchers.Main) {
                    call.resolve(buildResponse(data, fromCache = false, stale = false))
                }
            } catch (e: Exception) {
                // 3) Bloqueo o error de red => sin reintentos.
                //    Sirve caché de cualquier antigüedad si existe.
                Log.e(TAG, "Scraping falló: ${e.message}")
                val fallback = readCache(maxAgeMs = null)
                withContext(Dispatchers.Main) {
                    if (fallback != null) {
                        call.resolve(
                            buildResponse(fallback, fromCache = true, stale = true, error = e.message)
                        )
                    } else {
                        val err = JSObject()
                        err.put("error", e.message ?: "Error desconocido")
                        err.put("timestamp", System.currentTimeMillis())
                        val code = if (e is BlockedException) "BLOCKED" else "SCRAPING_ERROR"
                        call.reject(e.message ?: "Error de scraping", code, err)
                    }
                }
            }
        }
    }

    /**
     * Estadísticas de rendimiento de un jugador (página leistungsdatendetails).
     *
     * @param call.playerUrl URL del perfil (ej. .../profil/spieler/576028) o
     *                       ya de rendimiento (.../leistungsdatendetails/.../plus/1).
     *                       Se normaliza a leistungsdatendetails/plus/1.
     * @param call.forceRefresh true => ignora la caché fresca de stats.
     *
     * Anti-bloqueo igual que getRanking: delay aleatorio 4-8 s antes de la
     * única petición (si no hay caché fresca), mismos headers/cookies vía
     * fetchPage(), y ante 403/429/captcha sirve la caché de stats si existe.
     */
    @PluginMethod
    fun fetchPlayerStats(call: PluginCall) {
        val rawUrl = call.getString("playerUrl")?.trim().orEmpty()
        if (rawUrl.isEmpty()) {
            val err = JSObject()
            err.put("error", "Falta playerUrl: se necesita la URL del perfil del jugador")
            err.put("timestamp", System.currentTimeMillis())
            call.reject(
                "Falta playerUrl: se necesita la URL del perfil del jugador",
                "INVALID_URL",
                err,
            )
            return
        }

        val statsUrl = buildPlayerStatsUrl(rawUrl)
        val forceRefresh = call.getBoolean("forceRefresh", false) == true

        // 1) Caché fresca de stats => inmediata, sin delay ni red.
        if (!forceRefresh) {
            readStatsCache(statsUrl, maxAgeMs = CACHE_TTL_MS)?.let { cached ->
                Log.d(TAG, "Stats en caché fresca: se sirve sin tocar la red")
                call.resolve(buildResponse(cached, fromCache = true, stale = false))
                return
            }
        }

        // 2) Petición en fondo (IO), con delay anti-rate-limit previo.
        val scope = CoroutineScope(
            Dispatchers.IO + CoroutineExceptionHandler { _, e ->
                Log.e(TAG, "Excepción no capturada en coroutine (stats)", e)
            }
        )

        scope.launch {
            try {
                val waitMs = Random.nextLong(MIN_DELAY_MS, MAX_DELAY_MS + 1)
                Log.d(TAG, "Delay anti-rate-limit stats: ${waitMs / 1000} s antes de GET $statsUrl")
                delay(waitMs)

                val document = fetchPage(statsUrl)
                val stats = parsePlayerStats(document)
                if (stats.length() == 0) {
                    // Tabla no encontrada: los selectores pueden necesitar
                    // ajuste con el HTML real de TM (ver parsePlayerStats).
                    throw IOException(
                        "No se encontró la tabla de estadísticas en Transfermarkt " +
                            "(¿cambió el HTML de leistungsdatendetails?)"
                    )
                }

                val data = JSObject()
                data.put("playerUrl", statsUrl)
                data.put("stats", stats)
                data.put("total", stats.length())
                data.put("scrapedAt", System.currentTimeMillis())
                saveStatsCache(statsUrl, data)
                withContext(Dispatchers.Main) {
                    call.resolve(buildResponse(data, fromCache = false, stale = false))
                }
            } catch (e: Exception) {
                // 3) Bloqueo o error de red => sin reintentos: caché si existe.
                Log.e(TAG, "Stats falló: ${e.message}")
                val fallback = readStatsCache(statsUrl, maxAgeMs = null)
                withContext(Dispatchers.Main) {
                    if (fallback != null) {
                        call.resolve(
                            buildResponse(fallback, fromCache = true, stale = true, error = e.message)
                        )
                    } else {
                        val err = JSObject()
                        err.put("error", e.message ?: "Error desconocido")
                        err.put("timestamp", System.currentTimeMillis())
                        val code = if (e is BlockedException) "BLOCKED" else "SCRAPING_ERROR"
                        call.reject(e.message ?: "Error de scraping", code, err)
                    }
                }
            }
        }
    }

    /**
     * Normaliza la URL recibida a la de rendimiento:
     *  - .../profil/spieler/{id}            -> .../leistungsdatendetails/spieler/{id}/plus/1
     *  - .../leistungsdatendetails/.../plus/1 -> tal cual (sin query/fragment)
     *  - otra URL                            -> tal cual (TM redirige/falla claro)
     */
    private fun buildPlayerStatsUrl(rawUrl: String): String {
        var url = absolutize(rawUrl.trim())
            .substringBefore('?')
            .substringBefore('#')
        url = when {
            url.contains("/leistungsdatendetails/") -> url
            url.contains("/profil/spieler/") ->
                url.replace("/profil/spieler/", "/leistungsdatendetails/spieler/")
            url.contains("/perfil/jugador/") ->
                url.replace("/perfil/jugador/", "/leistungsdatendetails/spieler/")
            else -> url
        }
        if (Regex("""/spieler/\d+$""").containsMatchIn(url)) {
            url += "/plus/1"
        }
        return url
    }

    private fun buildResponse(
        data: JSObject,
        fromCache: Boolean,
        stale: Boolean,
        error: String? = null,
    ): JSObject {
        val response = JSObject()
        response.put("data", data)
        response.put("fromCache", fromCache)
        response.put("stale", stale)
        if (error != null) response.put("error", error)
        response.put("timestamp", System.currentTimeMillis())
        return response
    }

    // ------------------------------------------------------------------
    // Scraping
    // ------------------------------------------------------------------

    private suspend fun scrapeRanking(): JSObject {
        val allPlayers = JSArray()
        val seenProfiles = mutableSetOf<String>()
        var page = 1
        var hasMorePages = true

        while (hasMorePages && page <= MAX_PAGES) {
            // detailsuche pagina por path: página 1 = URL base, luego /page/N.
            val url = if (page == 1) {
                "$BASE_URL$SEARCH_URL"
            } else {
                "$BASE_URL$SEARCH_URL/page/$page"
            }
            Log.d(TAG, "GET $url")

            val document = try {
                fetchPage(url)
            } catch (e: NotFoundException) {
                // 404 después de la primera página = fin de la lista:
                // se conserva lo ya scrapeado en vez de perder todo.
                if (allPlayers.length() > 0) {
                    Log.w(TAG, "404 en página $page: se corta la paginación con ${allPlayers.length()} jugadores")
                    break
                }
                throw e
            }
            val rows = selectPlayerRows(document)
            var added = 0

            for (row in rows) {
                val player = parsePlayerRow(row) ?: continue
                val profile = player.optString("profileUrl")
                // Dedup por perfil: protección ante paginación solapada.
                if (profile.isNotEmpty() && !seenProfiles.add(profile)) continue
                allPlayers.put(player)
                added++
            }

            Log.d(TAG, "Página $page: $added jugadores (de ${rows.size} filas)")

            hasMorePages = added > 0 && hasNextPage(document, page)

            if (hasMorePages && page < MAX_PAGES) {
                val waitMs = Random.nextLong(MIN_DELAY_MS, MAX_DELAY_MS + 1)
                Log.d(TAG, "Delay anti-rate-limit: ${waitMs / 1000} s antes de la página ${page + 1}")
                delay(waitMs)
            }
            page++
        }

        if (allPlayers.length() == 0) {
            // HTTP 200 sin tabla (página de verificación/WAF) o selectores
            // vencidos: NUNCA devolver éxito vacío, porque la UI lo muestra
            // como "sin datos" sin ningún error visible. Al lanzar, el
            // catch de getRanking sirve caché real o rechaza SCRAPING_ERROR.
            throw IOException(
                "SCRAPING_ERROR: no se encontraron jugadores en Transfermarkt " +
                    "(¿cambió el HTML o se recibió una página de verificación?)"
            )
        }

        Log.d(TAG, "Scraping terminado: ${allPlayers.length()} jugadores")

        val data = JSObject()
        data.put("players", allPlayers)
        data.put("total", allPlayers.length())
        data.put("scrapedAt", System.currentTimeMillis())
        return data
    }

    /**
     * Una petición. Devuelve el documento parseado (ya con el body consumido
     * y la respuesta cerrada: no quedan streams abiertos entre páginas).
     *
     * @throws BlockedException ante 403/429/captcha (no reintentar)
     * @throws NotFoundException ante HTTP 404 (URL vencida o fuera de rango)
     * @throws IOException ante errores 5xx u otros códigos inesperados
     */
    private fun fetchPage(url: String): Document {
        val request = Request.Builder()
            .url(url)
            .headers(headers)
            .get()
            .build()

        httpClient.newCall(request).execute().use { response ->
            return when (response.code) {
                200 -> {
                    val html = response.body?.string().orEmpty()
                    if (looksLikeBlockPage(html)) {
                        throw BlockedException("Transfermarkt respondió una página de verificación (captcha/WAF)")
                    }
                    // baseUri = BASE_URL para que absUrl() resuelva fotos/links.
                    Jsoup.parse(html, BASE_URL)
                }
                403 -> throw BlockedException("HTTP 403 de Transfermarkt: acceso denegado (posible bloqueo)")
                404 -> throw NotFoundException("SCRAPING_ERROR: URL no encontrada (404): $url")
                429 -> throw BlockedException("HTTP 429 de Transfermarkt: demasiadas peticiones (rate limit)")
                else -> throw IOException("Respuesta inesperada de Transfermarkt: HTTP ${response.code}")
            }
        }
    }

    /** Un 200 de WAF puede traer challenge en vez de la tabla. */
    private fun looksLikeBlockPage(html: String): Boolean {
        val lower = html.lowercase()
        val markers = listOf(
            "captcha",
            "verify you are human",
            "are you a robot",
            "access denied",
            "challenge-platform",
            "cf-challenge",
        )
        return markers.any { it in lower }
    }

    // ------------------------------------------------------------------
    // Parseo (selectores defensivos: el HTML de TM cambia seguido)
    // ------------------------------------------------------------------

    /**
     * ¿Hay página siguiente? detailsuche no usa a.next_page: pagina con
     * ul.tm-pagination y links a.tm-pagination__link a .../page/N.
     */
    private fun hasNextPage(document: Document, page: Int): Boolean {
        if (document.selectFirst("a.next_page") != null) return true
        val nextPath = "/page/${page + 1}"
        return document.select("a.tm-pagination__link").any { it.attr("href").endsWith(nextPath) }
    }

    /** Link al perfil del jugador (segmento alemán profil/spieler o español perfil/jugador). */
    private fun profileLink(row: Element): Element? =
        row.selectFirst("""a[href*="/profil/spieler/"], a[href*="/perfil/jugador/"]""")

    private fun selectPlayerRows(document: Document): List<Element> {
        val rows = document.select("table.items tbody tr, table.items tr")
            .filter { profileLink(it) != null }

        if (rows.isNotEmpty()) return rows

        // Fallbacks si cambia el markup de la tabla.
        return document.select(
            """tr:has(a[href*="/profil/spieler/"]), tr:has(a[href*="/perfil/jugador/"])"""
        )
    }

    private fun parsePlayerRow(row: Element): JSObject? {
        // Nombre + perfil: el link al perfil del jugador es la señal más estable.
        val nameLink = profileLink(row)
            ?: row.selectFirst(".hauptlink a")
            ?: return null

        val name = nameLink.text().trim()
        if (name.isEmpty()) return null

        val profileUrl = absolutize(nameLink.attr("abs:href").ifEmpty { nameLink.attr("href") })

        // Foto: img con pinta de foto de jugador; nunca el escudo del club.
        // En detailsuche la clase es bilderrahmen-fixed y el src trae /portrait/.
        val photoImg = row.selectFirst(
            "img[src*='/spieler/'], img[src*='/portrait/'], img.bilderrahmen, " +
                "img[class*='bilderrahmen'], .table_bild img"
        ) ?: row.selectFirst(".hauptlink img")
        val photoUrl = absolutize(photoImg?.attr("abs:src").orEmpty())

        val age = findAge(row)

        val position = findPosition(row)
        val club = findClub(row)
        val nationality = findNationality(row)

        // Valor de mercado: celda .rechts.hauptlink o la que tenga pinta de monto.
        val value = row.selectFirst(".rechts.hauptlink, td.rechts")?.text()?.trim()
            ?: row.select("td").map { it.text().trim() }
                .firstOrNull { Regex("""[\d.,]+\s*(mill\.|mil\.|€|\$)|€\s*[\d.,]+""").containsMatchIn(it) }
            ?: ""

        val player = JSObject()
        player.put("name", name)
        player.put("age", age)
        player.put("position", position)
        player.put("club", club)
        player.put("nationality", nationality)
        player.put("value", value)
        player.put("photoUrl", photoUrl)
        player.put("profileUrl", profileUrl)
        return player
    }

    /**
     * Nacionalidad: en Transfermarkt la bandera es un <img class="flagge">
     * (o con src .../flaggen/...) y el país va en su atributo title
     * (ej. title="Argentina"), a veces también en alt o en el <a> padre.
     * Si hay doble nacionalidad se devuelven ambas ("Argentina / Italia").
     * Sin bandera legible => "Desconocida" (el TS lo muestra tal cual).
     */
    private fun findNationality(row: Element): String {
        val flagImgs = row.select(
            "img.flagge, img.flag, img[src*='flagge'], img[src*='/flaggen/'], .flagge img, .flag img"
        )
        val fromImages = flagImgs.mapNotNull { flagTitle(it) }.distinct()
        if (fromImages.isNotEmpty()) return fromImages.joinToString(" / ")

        // Fallback: el title puede ir en un contenedor/enlace con clase flag*.
        val fromFlagElements = row.select("[class*='flagge'], [class*='flag']")
            .mapNotNull { el ->
                listOf(el.attr("title"), el.attr("alt"))
                    .firstOrNull { it.isNotBlank() }
                    ?.trim()
                    ?.takeIf { it.isNotEmpty() }
            }
            .distinct()
        if (fromFlagElements.isNotEmpty()) return fromFlagElements.joinToString(" / ")

        // Fallback: texto de la celda que contiene la bandera
        // (ej. <td><img class="flagge"> Argentina</td> sin title/alt).
        val fromFlagCells = row.select(
            "td:has(img.flagge), td:has(img.flag), td:has(img[src*='/flaggen/'])"
        ).mapNotNull { cell ->
            cell.text().trim().replace(Regex("\\s+"), " ")
                .takeIf { it.length in 3..40 }
        }.distinct()
        if (fromFlagCells.isNotEmpty()) return fromFlagCells.joinToString(" / ")

        return UNKNOWN_NATIONALITY
    }

    private fun flagTitle(img: Element): String? {
        val candidates = mutableListOf(img.attr("title"), img.attr("alt"))
        img.parent()?.let { parent ->
            if (parent.tagName() == "a") candidates += parent.attr("title")
        }
        return candidates.firstOrNull { it.isNotBlank() }
            ?.trim()
            ?.takeIf { it.isNotEmpty() }
    }

    private fun isFlagImage(img: Element): Boolean {
        val src = img.attr("src").lowercase()
        val cls = img.className().lowercase()
        return cls.contains("flagge") || cls.contains("flag") ||
            src.contains("flagge") || src.contains("/flaggen/")
    }

    /**
     * Edad, según la tabla:
     * - detailsuche: celda "Nacido / edad" con formato "17/01/2001 (25)"
     *   → la edad es el entero entre paréntesis al final. (Sin esto se
     *   confundiría con los partidos con la selección, otro entero .zentriert.)
     * - ranking clásico: entero en una celda .zentriert; la primera es el
     *   puesto del ranking, así que entre los enteros plausibles (14-55)
     *   se toma el segundo si hay dos, o el único si hay uno solo.
     */
    private fun findAge(row: Element): String {
        for (cell in row.select(".zentriert")) {
            val match = Regex("""\((\d{1,3})\)\s*$""").find(cell.text().trim())
            if (match != null) return match.groupValues[1]
        }

        val candidates = row.select(".zentriert")
            .map { it.text().trim() }
            .filter { it.matches(Regex("""\d{1,3}""")) && (it.toIntOrNull() ?: 0) in 14..55 }
        return if (candidates.size >= 2) candidates[1] else candidates.firstOrNull() ?: ""
    }

    private fun findPosition(row: Element): String {
        val direct = row.selectFirst(
            ".tabellenname .text-left, .player_data .text-left, .position .text-left, .hauptlink .text-left"
        )?.text()?.trim().orEmpty()
        if (direct.isNotEmpty()) return direct

        // Fallback por palabras clave (es/en), textos cortos de la fila.
        val keywords = listOf(
            "portero", "arquero", "defensa", "defensor", "mediocampista", "mediocampo",
            "mediocentro", "centrocampista", "mediapunta", "lateral",
            "delantero", "extremo", "goalkeeper", "defender", "midfielder", "forward", "winger", "striker",
        )
        // detailsuche: el puesto es el ownText de una celda de la tabla
        // interna (ej. "Mediocentro"), no un div/span con text() limpio.
        // Se busca el ownText más corto que contenga una keyword.
        val byOwnText = row.select("*")
            .map { it.ownText().trim() }
            .filter { text ->
                text.length in 3..40 && keywords.any { it in text.lowercase() }
            }
            .minByOrNull { it.length }
        if (!byOwnText.isNullOrEmpty()) return byOwnText

        return row.select("td div, td span")
            .map { it.text().trim() }
            .firstOrNull { text ->
                text.length in 3..40 && keywords.any { it in text.lowercase() }
            } ?: ""
    }

    private fun findClub(row: Element): String {
        // Ícono de club: img.clubicon con title/alt = nombre del club.
        // OJO: excluir banderas (img.flagge): su title es la nacionalidad,
        // no el club. Antes `td img[title]` podía devolver la bandera.
        val clubImg = row.selectFirst("img.clubicon, .club-name img")
            ?: row.select("td img[title]").firstOrNull { img ->
                !isFlagImage(img) && !img.className().lowercase().contains("bilderrahmen")
            }
        val fromImg = listOf(clubImg?.attr("title"), clubImg?.attr("alt"))
            .firstOrNull { !it.isNullOrBlank() }?.trim()
        if (!fromImg.isNullOrBlank()) return fromImg

        return row.selectFirst(".club-name")?.text()?.trim()
            ?: row.selectFirst("td .text-left")?.text()?.trim()
            ?: ""
    }

    private fun absolutize(url: String): String {
        val trimmed = url.trim()
        return when {
            trimmed.isEmpty() || trimmed.startsWith("http") -> trimmed
            trimmed.startsWith("//") -> "https:$trimmed"
            trimmed.startsWith("/") -> "$BASE_URL$trimmed"
            else -> "$BASE_URL/$trimmed"
        }
    }

    // ------------------------------------------------------------------
    // Parseo de estadísticas del perfil (leistungsdatendetails)
    //
    // Defensivo a propósito: el HTML de TM cambia y los selectores exactos
    // solo se confirman con la página real. Estrategia:
    //  1) Elegir la tabla candidata (table.items u otra) cuyos encabezados
    //     mejor coincidan con competición/partidos/goles/asistencias/minutos.
    //  2) Si hay encabezados útiles, mapear columnas por nombre (es/de/en).
    //  3) Sin encabezados, fallback posicional: competición y luego
    //     partidos/goles/asistencias, minutos = mayor número restante.
    // Todos los valores vuelven como texto tal como los muestra TM
    // ("-", "1.983", ...), igual que age/value del ranking.
    // ------------------------------------------------------------------

    private fun parsePlayerStats(document: Document): JSArray {
        val result = JSArray()
        val table = selectStatsTable(document) ?: return result
        val headers = statsTableHeaders(table)
        val cols = headerColumns(headers)

        for (row in table.select("tbody tr, tr")) {
            val cells: List<Element> = row.select("> td")
            val stat = parseStatsRow(cells, cols) ?: continue
            result.put(stat)
        }
        return result
    }

    private fun selectStatsTable(document: Document): Element? {
        val candidates = document.select("table.items, table")
        var best: Element? = null
        var bestMatched = -1
        var bestRows = -1

        for (table in candidates) {
            val headers = statsTableHeaders(table)
            val matched = statsHeaderAliases.count { (_, aliases) ->
                indexOfHeader(headers, aliases) != null
            }
            val dataRows = table.select("tbody tr, tr").count { it.select("> td").isNotEmpty() }
            val isItems = table.hasClass("items")
            // items como desempate: una tabla con igual score pero class items gana.
            val beats = matched > bestMatched ||
                (matched == bestMatched && isItems && best?.hasClass("items") != true) ||
                (matched == bestMatched && dataRows > bestRows)
            if (beats) {
                best = table
                bestMatched = matched
                bestRows = dataRows
            }
        }

        // Con >=2 encabezados reconocidos la tabla es casi seguro la buena.
        return if (bestMatched >= 2) best else (document.selectFirst("table.items") ?: best)
    }

    private fun statsTableHeaders(table: Element): List<String> {
        val theadCells = table.select("thead tr th, thead tr td")
        if (theadCells.isNotEmpty()) return theadCells.map { headerText(it) }
        return table.selectFirst("tr")?.select("th")?.map { headerText(it) } ?: emptyList()
    }

    private fun headerText(cell: Element): String {
        val text = cell.text().trim()
        if (text.isNotEmpty()) return text
        val img = cell.selectFirst("img")
        return listOf(cell.attr("title"), img?.attr("title"), img?.attr("alt"))
            .firstOrNull { !it.isNullOrBlank() }
            ?.trim()
            .orEmpty()
    }

    private fun headerColumns(headers: List<String>): StatsColumns {
        return StatsColumns(
            competition = indexOfHeader(headers, statsHeaderAliases.getValue("competition")) ?: 0,
            matches = indexOfHeader(headers, statsHeaderAliases.getValue("matches")),
            goals = indexOfHeader(headers, statsHeaderAliases.getValue("goals")),
            assists = indexOfHeader(headers, statsHeaderAliases.getValue("assists")),
            minutes = indexOfHeader(headers, statsHeaderAliases.getValue("minutes")),
        )
    }

    private fun indexOfHeader(headers: List<String>, aliases: List<String>): Int? {
        if (headers.isEmpty()) return null
        val normalized = headers.map { normalizeHeader(it) }
        for (alias in aliases) {
            val idx = normalized.indexOfFirst {
                it == alias || it.startsWith("$alias ") || (" $alias " in " $it ")
            }
            if (idx >= 0) return idx
        }
        return null
    }

    private fun parseStatsRow(cells: List<Element>, cols: StatsColumns): JSObject? {
        // Una sola celda = subencabezado de temporada/grupo (colspan), no dato.
        if (cells.size <= 1) return null

        val competitionIdx = cols.competition.coerceIn(0, cells.lastIndex)
        val competition = competitionText(cells[competitionIdx])
        if (competition.isEmpty() || isTotalLabel(competition) || isHeaderLabel(competition)) {
            return null
        }

        var matches: String
        var goals: String
        var assists: String
        var minutes: String

        val mappedCount = listOf(cols.matches, cols.goals, cols.assists, cols.minutes)
            .count { it != null }
        if (mappedCount >= 2) {
            matches = cellTextAt(cells, cols.matches)
            goals = cellTextAt(cells, cols.goals)
            assists = cellTextAt(cells, cols.assists)
            minutes = cellTextAt(cells, cols.minutes)
        } else {
            // Fallback posicional tras la competición: suele seguir el orden
            // partidos, goles, asistencias; minutos es el número mayor que
            // sigue (hay columnas intermedias de tarjetas/penales).
            val rest = cells.drop(competitionIdx + 1)
            matches = rest.getOrNull(0)?.let { cleanCellText(it) } ?: "-"
            goals = rest.getOrNull(1)?.let { cleanCellText(it) } ?: "-"
            assists = rest.getOrNull(2)?.let { cleanCellText(it) } ?: "-"
            minutes = rest.drop(3)
                .mapNotNull { cell ->
                    val text = cleanCellText(cell)
                    parsePlainLong(text)?.let { value -> value to text }
                }
                .maxByOrNull { it.first }
                ?.second
                ?: "-"
        }

        // Fila sin ningún dato (todo "-" o vacío): no aporta, se descarta.
        if (listOf(matches, goals, assists, minutes).all { it.isBlank() || it == "-" }) {
            return null
        }

        val stat = JSObject()
        stat.put("competition", competition)
        stat.put("matches", matches.ifBlank { "-" })
        stat.put("goals", goals.ifBlank { "-" })
        stat.put("assists", assists.ifBlank { "-" })
        stat.put("minutes", minutes.ifBlank { "-" })
        return stat
    }

    private fun competitionText(cell: Element): String {
        val linkText = cell.selectFirst("a")?.text()?.trim().orEmpty()
        return linkText.takeIf { it.isNotEmpty() } ?: cleanCellText(cell)
    }

    private fun cleanCellText(cell: Element): String =
        cell.text().trim().replace(Regex("\\s+"), " ")

    private fun cellTextAt(cells: List<Element>, index: Int?): String {
        if (index == null) return "-"
        val text = cells.getOrNull(index)?.let { cleanCellText(it) }.orEmpty()
        return text.ifEmpty { "-" }
    }

    private fun isTotalLabel(text: String): Boolean {
        val norm = normalizeHeader(text)
        return norm == "total" || norm == "gesamt" || norm == "suma" ||
            norm.startsWith("total ") || norm.startsWith("gesamt ")
    }

    private fun isHeaderLabel(text: String): Boolean {
        val norm = normalizeHeader(text)
        return norm in setOf("competicion", "wettbewerb", "competition", "torneo")
    }

    /** "1.983" / "1,983" -> 1983. Solo para elegir la columna de minutos. */
    private fun parsePlainLong(raw: String): Long? {
        val digits = raw.replace("\u00a0", " ").replace(Regex("[^\\d]"), "")
        if (digits.isEmpty()) return null
        return digits.toLongOrNull()
    }

    private fun normalizeHeader(raw: String): String {
        val noAccents = Normalizer.normalize(raw.lowercase(), Normalizer.Form.NFD)
            .replace(Regex("\\p{Mn}+"), "")
        return noAccents
            .replace(Regex("[^a-z0-9]+"), " ")
            .trim()
            .replace(Regex("\\s+"), " ")
    }

    // ------------------------------------------------------------------
    // Caché local (SharedPreferences, TTL 24 h)
    // ------------------------------------------------------------------

    private fun prefs() = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private fun saveCache(data: JSObject) {
        prefs().edit()
            .putString(CACHE_KEY, data.toString())
            .putLong(CACHE_TS_KEY, System.currentTimeMillis())
            .apply()
        Log.d(TAG, "Ranking guardado en caché local")
    }

    /**
     * @param maxAgeMs null => acepta caché de cualquier antigüedad (fallback).
     */
    private fun readCache(maxAgeMs: Long?): JSObject? {
        val store = prefs()
        val ts = store.getLong(CACHE_TS_KEY, 0L)
        if (ts == 0L) return null

        if (maxAgeMs != null && System.currentTimeMillis() - ts > maxAgeMs) {
            Log.d(TAG, "Caché vencida (${(System.currentTimeMillis() - ts) / 3_600_000} h)")
            return null
        }

        val raw = store.getString(CACHE_KEY, null) ?: return null
        return try {
            val cached = JSObject(raw)
            val players = cached.optJSONArray("players")
            if (players == null || players.length() == 0) {
                // Caché vacía envenenada (versiones anteriores guardaban un
                // "éxito" sin jugadores): descartarla para re-scrapear o
                // mostrar el error real, en vez de servir vacío para siempre.
                Log.w(TAG, "Caché vacía detectada, se descarta")
                store.edit().remove(CACHE_KEY).remove(CACHE_TS_KEY).apply()
                return null
            }
            cached
        } catch (e: Exception) {
            Log.w(TAG, "Caché corrupta, se descarta", e)
            store.edit().remove(CACHE_KEY).remove(CACHE_TS_KEY).apply()
            null
        }
    }

    // Caché de stats por jugador: misma prefs, claves derivadas de la URL
    // normalizada (SHA-256), mismo TTL de 24 h que el ranking.

    private fun saveStatsCache(statsUrl: String, data: JSObject) {
        val key = statsCacheKey(statsUrl)
        prefs().edit()
            .putString(STATS_CACHE_PREFIX + key, data.toString())
            .putLong(STATS_CACHE_TS_PREFIX + key, System.currentTimeMillis())
            .apply()
        Log.d(TAG, "Stats guardadas en caché local")
    }

    /**
     * @param maxAgeMs null => acepta caché de cualquier antigüedad (fallback).
     */
    private fun readStatsCache(statsUrl: String, maxAgeMs: Long?): JSObject? {
        val key = statsCacheKey(statsUrl)
        val store = prefs()
        val ts = store.getLong(STATS_CACHE_TS_PREFIX + key, 0L)
        if (ts == 0L) return null

        if (maxAgeMs != null && System.currentTimeMillis() - ts > maxAgeMs) {
            Log.d(TAG, "Caché de stats vencida (${(System.currentTimeMillis() - ts) / 3_600_000} h)")
            return null
        }

        val raw = store.getString(STATS_CACHE_PREFIX + key, null) ?: return null
        return try {
            val cached = JSObject(raw)
            val stats = cached.optJSONArray("stats")
            if (stats == null || stats.length() == 0) {
                Log.w(TAG, "Caché de stats vacía detectada, se descarta")
                store.edit()
                    .remove(STATS_CACHE_PREFIX + key)
                    .remove(STATS_CACHE_TS_PREFIX + key)
                    .apply()
                return null
            }
            cached
        } catch (e: Exception) {
            Log.w(TAG, "Caché de stats corrupta, se descarta", e)
            store.edit()
                .remove(STATS_CACHE_PREFIX + key)
                .remove(STATS_CACHE_TS_PREFIX + key)
                .apply()
            null
        }
    }

    private fun statsCacheKey(statsUrl: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(statsUrl.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it.toInt() and 0xff) }
    }

    // ------------------------------------------------------------------
    // CookieJar en memoria (sesión entre páginas, como un navegador)
    // ------------------------------------------------------------------

    private class InMemoryCookieJar : CookieJar {
        private val store = mutableMapOf<String, List<Cookie>>()

        override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
            val previous = store[url.host].orEmpty()
            // Reemplazar por nombre, no apilar duplicados en cada respuesta.
            val merged = (previous.filter { old ->
                cookies.none { it.name == old.name }
            } + cookies)
            store[url.host] = merged
        }

        override fun loadForRequest(url: HttpUrl): List<Cookie> =
            store[url.host].orEmpty()
    }
}
