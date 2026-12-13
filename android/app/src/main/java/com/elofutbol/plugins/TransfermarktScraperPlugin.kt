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
import java.util.concurrent.TimeUnit
import kotlin.random.Random

/**
 * Plugin nativo de Capacitor: scraping de Transfermarkt (solo Android).
 *
 * Devuelve el ranking de jugadores argentinos más valiosos:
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
        // land_id=9 => Argentina. wertvollstespieler/marktwertetop => ranking por valor.
        private const val RANKING_URL =
            "/spieler-statistik/wertvollstespieler/marktwertetop" +
                "?land_id=9&verein_id=&wettbewerb_id=&posid=&altersklasse=&leihe=&w_plus=&plus=&outputtype=detail"

        private const val PREFS_NAME = "elo_futbol_transfermarkt_cache"
        private const val CACHE_KEY = "ranking"
        private const val CACHE_TS_KEY = "ranking_ts"

        /** TTL de caché: 24 horas. Dentro de ese plazo no se toca la red. */
        const val CACHE_TTL_MS = 24L * 60 * 60 * 1000

        private const val MIN_DELAY_MS = 4_000L
        private const val MAX_DELAY_MS = 8_000L
        private const val MAX_PAGES = 10
        private const val TIMEOUT_S = 30L
    }

    /** Se lanza ante 403/429/captcha: corta el scraping, sin reintentos. */
    private class BlockedException(message: String) : Exception(message)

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
            val url = "$BASE_URL$RANKING_URL&page=$page"
            Log.d(TAG, "GET $url")

            val document = fetchPage(url)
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

            hasMorePages = added > 0 && document.selectFirst("a.next_page") != null

            if (hasMorePages && page < MAX_PAGES) {
                val waitMs = Random.nextLong(MIN_DELAY_MS, MAX_DELAY_MS + 1)
                Log.d(TAG, "Delay anti-rate-limit: ${waitMs / 1000} s antes de la página ${page + 1}")
                delay(waitMs)
            }
            page++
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

    private fun selectPlayerRows(document: Document): List<Element> {
        val rows = document.select("table.items tbody tr, table.items tr")
            .filter { it.selectFirst("""a[href*="/profil/spieler/"]""") != null }

        if (rows.isNotEmpty()) return rows

        // Fallbacks si cambia el markup de la tabla.
        return document.select("""tr:has(a[href*="/profil/spieler/"])""")
    }

    private fun parsePlayerRow(row: Element): JSObject? {
        // Nombre + perfil: el link al perfil del jugador es la señal más estable.
        val nameLink = row.selectFirst("""a[href*="/profil/spieler/"]""")
            ?: row.selectFirst(".hauptlink a")
            ?: return null

        val name = nameLink.text().trim()
        if (name.isEmpty()) return null

        val profileUrl = absolutize(nameLink.attr("abs:href").ifEmpty { nameLink.attr("href") })

        // Foto: img con pinta de foto de jugador; nunca el escudo del club.
        val photoImg = row.selectFirst("img[src*='/spieler/'], img.bilderrahmen, .table_bild img")
            ?: row.selectFirst(".hauptlink img")
        val photoUrl = absolutize(photoImg?.attr("abs:src").orEmpty())

        // Edad: TM la muestra como entero en una celda .zentriert,
        // pero la PRIMERA celda .zentriert es el puesto del ranking.
        val age = row.select(".zentriert").drop(1)
            .firstOrNull { it.text().trim().matches(Regex("""\d{1,3}""")) }
            ?.text()?.trim()
            ?: ""

        val position = findPosition(row)
        val club = findClub(row)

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
        player.put("value", value)
        player.put("photoUrl", photoUrl)
        player.put("profileUrl", profileUrl)
        return player
    }

    private fun findPosition(row: Element): String {
        val direct = row.selectFirst(
            ".tabellenname .text-left, .player_data .text-left, .position .text-left, .hauptlink .text-left"
        )?.text()?.trim().orEmpty()
        if (direct.isNotEmpty()) return direct

        // Fallback por palabras clave (es/en), textos cortos de la fila.
        val keywords = listOf(
            "portero", "arquero", "defensa", "defensor", "mediocampista", "mediocampo",
            "delantero", "extremo", "goalkeeper", "defender", "midfielder", "forward", "winger", "striker",
        )
        return row.select("td div, td span")
            .map { it.text().trim() }
            .firstOrNull { text ->
                text.length in 3..40 && keywords.any { it in text.lowercase() }
            } ?: ""
    }

    private fun findClub(row: Element): String {
        // Ícono de club: img.clubicon con title/alt = nombre del club.
        val clubImg = row.selectFirst("img.clubicon, .club-name img, td img[title]")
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
            JSObject(raw)
        } catch (e: Exception) {
            Log.w(TAG, "Caché corrupta, se descarta", e)
            store.edit().remove(CACHE_KEY).remove(CACHE_TS_KEY).apply()
            null
        }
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
