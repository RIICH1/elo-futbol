package com.elofutbol.plugins

import android.content.Context
import android.content.pm.ApplicationInfo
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
import java.time.LocalDate
import java.time.format.DateTimeFormatter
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
        private const val MATCH_CACHE_PREFIX = "match_"
        private const val MATCH_CACHE_TS_PREFIX = "match_ts_"
        private const val RECENT_CACHE_PREFIX = "recent_"
        private const val RECENT_CACHE_TS_PREFIX = "recent_ts_"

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

    /** Cabecera del partido: equipos + marcador final + fecha (para el ELO). */
    private data class MatchHeader(
        val homeId: String,
        val homeName: String,
        val awayId: String,
        val awayName: String,
        val homeGoals: Int?,
        val awayGoals: Int?,
        val dateIso: String,
    )

    /** Resultado del parseo de un reporte de partido (filtrado argentinos). */
    private data class MatchParseResult(val filtered: JSArray, val totalFound: Int)

    /** Partido candidato del spielplan de un club (para ordenar por fecha). */
    private data class MatchCandidate(val url: String, val date: LocalDate?, val domIndex: Int)

    /** Jugador enlazado en un evento del reporte (nombre/ID/URL de perfil). */
    private data class EventPlayer(val name: String, val id: String, val url: String)

    /** Alias es/de/en de los encabezados de la tabla de rendimiento. */
    private val statsHeaderAliases: Map<String, List<String>> = linkedMapOf(
        "competition" to listOf("competicion", "wettbewerb", "competition", "torneo"),
        "matches" to listOf("partidos jugados", "partidos", "spiele", "matches", "pj", "sp"),
        "goals" to listOf("goles", "tore", "goals", "tor"),
        "assists" to listOf("asistencias", "vorlagen", "assists", "vorl"),
        "minutes" to listOf("minutos jugados", "minutos", "minuten", "minutes", "min"),
    )

    private val cookieJar = InMemoryCookieJar()

    /** Caché en memoria de nombres de competición (id TM -> nombre). */
    private val competitionNameCache = mutableMapOf<String, String>()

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
            // OJO: NO fijar Accept-Encoding a mano. Si la app lo manda,
            // OkHttp desactiva su descompresión transparente y el body
            // llega como gzip crudo (Jsoup no encuentra ninguna fila).
            // Sin este header, OkHttp agrega "Accept-Encoding: gzip" solo
            // y descomprime la respuesta automáticamente.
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
        val playerId = Regex("""/spieler/(\d+)""").find(statsUrl)?.groupValues?.get(1).orEmpty()
        if (playerId.isEmpty()) {
            val err = JSObject()
            err.put("error", "No se pudo extraer el ID del jugador de la URL: $rawUrl")
            err.put("timestamp", System.currentTimeMillis())
            call.reject("URL de jugador inválida", "INVALID_URL", err)
            return
        }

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
                Log.d(TAG, "Delay anti-rate-limit stats: ${waitMs / 1000} s antes de GET performance-game/$playerId")
                delay(waitMs)

                // Transfermarkt ahora renderiza la tabla de rendimiento con un
                // web component que consume la API JSON /ceapi/performance-game.
                // El HTML de leistungsdatendetails ya no trae la tabla, así que
                // se consume la API directamente y se agrega por competición.
                val ceapiUrl = "https://www.transfermarkt.com.ar/ceapi/performance-game/$playerId"
                val body = fetchText(ceapiUrl)
                val stats = parsePlayerStatsJson(body)
                if (stats.length() == 0) {
                    throw IOException(
                        "No se encontraron estadísticas de rendimiento en Transfermarkt " +
                            "(¿cambió la API de performance-game?)"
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

    /**
     * Eventos de un partido individual (reporte spielbericht): amonestaciones,
     * penaltis fallados y cambios — filtrados a jugadores argentinos.
     *
     * Detección de argentinos: esta página NO trae imágenes de banderas, así
     * que se cruzan los IDs de perfil de los eventos contra los IDs de la
     * caché del ranking (los 250 argentinos ya scrapeados). Si un layout
     * futuro sí trae bandera, también se acepta por title="Argentina".
     *
     * @param call.url URL del reporte (ej. .../spielbericht/index/spielbericht/984055);
     *                 se acepta también el alias `matchUrl`.
     * @param call.forceRefresh true => ignora la caché fresca de eventos.
     *
     * Mismo patrón anti-bloqueo que stats/ranking: delay 4-8 s en cache miss,
     * fetchPage() compartido y caché propia de 24 h (los eventos no cambian).
     * Por ahora sin UI: el resultado se loguea con Log.d para diagnóstico.
     */
    @PluginMethod
    fun fetchMatchEvents(call: PluginCall) {
        val rawUrl = (call.getString("url") ?: call.getString("matchUrl"))?.trim().orEmpty()
        if (rawUrl.isEmpty()) {
            val err = JSObject()
            err.put("error", "Falta url: se necesita la URL del reporte del partido")
            err.put("timestamp", System.currentTimeMillis())
            call.reject(
                "Falta url: se necesita la URL del reporte del partido",
                "INVALID_URL",
                err,
            )
            return
        }

        val matchUrl = absolutize(rawUrl).substringBefore('?').substringBefore('#')
        val forceRefresh = call.getBoolean("forceRefresh", false) == true

        if (!forceRefresh) {
            readMatchCache(matchUrl, maxAgeMs = CACHE_TTL_MS)?.let { cached ->
                Log.d(TAG, "Eventos en caché fresca: se sirve sin tocar la red")
                call.resolve(buildResponse(cached, fromCache = true, stale = false))
                return
            }
        }

        val scope = CoroutineScope(
            Dispatchers.IO + CoroutineExceptionHandler { _, e ->
                Log.e(TAG, "Excepción no capturada en coroutine (match events)", e)
            }
        )

        scope.launch {
            try {
                val waitMs = Random.nextLong(MIN_DELAY_MS, MAX_DELAY_MS + 1)
                Log.d(TAG, "Delay anti-rate-limit match: ${waitMs / 1000} s antes de GET $matchUrl")
                delay(waitMs)

                val document = fetchPage(matchUrl)
                val result = parseMatchEvents(document, rankingArgentineIds())
                if (result.totalFound == 0) {
                    throw IOException(
                        "SCRAPING_ERROR: no se encontraron eventos en el reporte " +
                            "(¿cambió el HTML de spielbericht o el partido aún no se jugó?)"
                    )
                }

                Log.d(
                    TAG,
                    "fetchMatchEvents: ${result.totalFound} eventos en total, " +
                        "${result.filtered.length()} de argentinos"
                )
                for (i in 0 until result.filtered.length()) {
                    val ev = result.filtered.optJSONObject(i) ?: continue
                    Log.d(
                        TAG,
                        "ARG ${ev.optString("type")} ${ev.optString("minute")} " +
                            "${ev.optString("playerName")} (${ev.optString("team")}) — ${ev.optString("detail")}"
                    )
                }

                val header = parseMatchHeader(document)
                val data = JSObject()
                data.put("matchUrl", matchUrl)
                data.put(
                    "matchId",
                    Regex("""/spielbericht/(\d+)""").find(matchUrl)?.groupValues?.get(1).orEmpty()
                )
                data.put("homeTeamId", header.homeId)
                data.put("homeTeamName", header.homeName)
                data.put("awayTeamId", header.awayId)
                data.put("awayTeamName", header.awayName)
                data.put("homeGoals", header.homeGoals ?: -1)
                data.put("awayGoals", header.awayGoals ?: -1)
                data.put("matchDate", header.dateIso)
                data.put("events", result.filtered)
                data.put("total", result.filtered.length())
                data.put("totalFound", result.totalFound)
                data.put("scrapedAt", System.currentTimeMillis())
                saveMatchCache(matchUrl, data)
                withContext(Dispatchers.Main) {
                    call.resolve(buildResponse(data, fromCache = false, stale = false))
                }
            } catch (e: Exception) {
                Log.e(TAG, "Match events falló: ${e.message}")
                val fallback = readMatchCache(matchUrl, maxAgeMs = null)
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
     * Últimos partidos jugados de un club (URLs de sus reportes spielbericht),
     * para encadenar con fetchMatchEvents sin scrapeá todos los partidos.
     *
     * @param call.clubUrl URL del perfil del club (ej.
     *        .../atletico-de-madrid/startseite/verein/13); se acepta también
     *        `url` o una URL ya de spielplan. Se normaliza a
     *        .../{slug}/spielplan/verein/{id} (temporada actual por defecto).
     * @param call.limit cantidad de partidos recientes (def. 3, rango 1..10).
     * @param call.forceRefresh true => ignora la caché fresca de la lista.
     *
     * Mismo patrón anti-bloqueo: delay 4-8 s en cache miss + fetchPage(),
     * con caché propia de 24 h (la lista cambia recién tras cada fecha).
     */
    @PluginMethod
    fun fetchRecentMatches(call: PluginCall) {
        val rawClubUrl = (call.getString("clubUrl") ?: call.getString("url"))
            ?.trim().orEmpty()
        if (rawClubUrl.isEmpty()) {
            val err = JSObject()
            err.put("error", "Falta clubUrl: se necesita la URL del perfil del club")
            err.put("timestamp", System.currentTimeMillis())
            call.reject(
                "Falta clubUrl: se necesita la URL del perfil del club",
                "INVALID_URL",
                err,
            )
            return
        }

        val spielplanUrl = buildSpielplanUrl(rawClubUrl)
        if (spielplanUrl == null) {
            val err = JSObject()
            err.put(
                "error",
                "clubUrl inválida (se espera .../{club}/startseite/verein/{id}): $rawClubUrl"
            )
            err.put("timestamp", System.currentTimeMillis())
            call.reject("clubUrl inválida", "INVALID_URL", err)
            return
        }

        val limit = (call.getInt("limit", 3) ?: 3).coerceIn(1, 10)
        val forceRefresh = call.getBoolean("forceRefresh", false) == true

        if (!forceRefresh) {
            readRecentCache(spielplanUrl, limit, maxAgeMs = CACHE_TTL_MS)?.let { cached ->
                Log.d(TAG, "Partidos recientes en caché fresca: se sirve sin tocar la red")
                call.resolve(buildResponse(cached, fromCache = true, stale = false))
                return
            }
        }

        val scope = CoroutineScope(
            Dispatchers.IO + CoroutineExceptionHandler { _, e ->
                Log.e(TAG, "Excepción no capturada en coroutine (recent matches)", e)
            }
        )

        scope.launch {
            try {
                val waitMs = Random.nextLong(MIN_DELAY_MS, MAX_DELAY_MS + 1)
                Log.d(TAG, "Delay anti-rate-limit spielplan: ${waitMs / 1000} s antes de GET $spielplanUrl")
                delay(waitMs)

                val document = fetchPage(spielplanUrl)
                val matchUrls = parseRecentMatches(document, limit)
                if (matchUrls.isEmpty()) {
                    throw IOException(
                        "SCRAPING_ERROR: no se encontraron partidos jugados en el spielplan " +
                            "(¿cambió el HTML?)"
                    )
                }

                Log.d(TAG, "fetchRecentMatches: ${matchUrls.size} partidos jugados recientes")
                matchUrls.forEach { Log.d(TAG, "  partido: $it") }

                val matches = JSArray()
                matchUrls.forEach { matches.put(it) }
                val data = JSObject()
                data.put("clubUrl", absolutize(rawClubUrl))
                data.put("spielplanUrl", spielplanUrl)
                data.put("matches", matches)
                data.put("total", matches.length())
                data.put("scrapedAt", System.currentTimeMillis())
                saveRecentCache(spielplanUrl, limit, data)
                withContext(Dispatchers.Main) {
                    call.resolve(buildResponse(data, fromCache = false, stale = false))
                }
            } catch (e: Exception) {
                Log.e(TAG, "FetchRecentMatches falló: ${e.message}")
                val fallback = readRecentCache(spielplanUrl, limit, maxAgeMs = null)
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

    /** ".../{slug}/startseite|spielplan/verein/{id}" -> URL del spielplan. */
    private fun buildSpielplanUrl(rawClubUrl: String): String? {
        val url = absolutize(rawClubUrl.trim())
        val match = Regex("""^(?:https?://[^/]+)?(/[^/\s]+)/(?:startseite|spielplan)/verein/(\d+)""")
            .find(url) ?: return null
        val slug = match.groupValues[1]
        val clubId = match.groupValues[2]
        return "$BASE_URL$slug/spielplan/verein/$clubId"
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
            if (response.code != 200) {
                Log.w(TAG, "HTTP ${response.code} url=$url")
            }
            return when (response.code) {
                200 -> {
                    val html = response.body?.string().orEmpty()
                    val blockPage = looksLikeBlockPage(html)
                    Log.d(TAG, "HTTP 200 len=${html.length} blockPage=$blockPage url=$url")
                    val debuggable = (context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
                    if (debuggable) {
                        // Diagnóstico solo-debug (para Logcat en emulador/celular):
                        // primeras 500 chars — ¿tabla real o página de verificación?
                        Log.d(TAG, "HTML[0..500]: " + html.take(500).replace(Regex("""\s+"""), " "))
                    }
                    if (blockPage) {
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

    /**
     * Una petición que devuelve el cuerpo como texto (para endpoints JSON como
     * /ceapi/...). Misma gestión de códigos HTTP que fetchPage().
     */
    private fun fetchText(url: String): String {
        val request = Request.Builder()
            .url(url)
            .headers(headers)
            .get()
            .build()

        httpClient.newCall(request).execute().use { response ->
            if (response.code != 200) {
                Log.w(TAG, "HTTP ${response.code} url=$url")
            }
            return when (response.code) {
                200 -> {
                    val text = response.body?.string().orEmpty()
                    if (looksLikeBlockPage(text)) {
                        throw BlockedException("Transfermarkt respondió una página de verificación (captcha/WAF)")
                    }
                    text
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
            "cloudflare",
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
        // Foto en mejor resolución: la CDN de TM sirve /portrait/medium/
        // y /portrait/big/ además de /small/ (verificado; /large/ no existe).
        // La UI degrada a /small/ si la imagen falla al cargar.
        val rawPhotoUrl = absolutize(photoImg?.attr("abs:src").orEmpty())
        val photoUrl = rawPhotoUrl.replace("/portrait/small/", "/portrait/medium/")

        val age = findAge(row)

        val position = findPosition(row)
        val normalizedPosition = normalizePosition(position)
        val club = findClub(row)
        val clubUrl = findClubUrl(row)
        val clubLogoUrl = findClubLogo(row)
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
        // Liga estricta para el futuro Glicko: categoría normalizada.
        player.put("normalizedPosition", normalizedPosition)
        player.put("club", club)
        player.put("clubUrl", clubUrl)
        player.put("clubLogoUrl", clubLogoUrl)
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

    /**
     * Normaliza el puesto crudo de TM a las categorías estrictas ("ligas"
     * separadas para el cálculo Glicko). El orden importa: primero las
     * variantes específicas, después las genéricas — p. ej. "Mediocentro
     * ofensivo" contiene "Mediocentro", y "Mediocentro defensivo" debe ir
     * a Pivote, no a Mediocentro. Sin coincidencia => "Otro" (el texto
     * crudo queda en el campo `position` para display/depuración).
     */
    private fun normalizePosition(rawPosition: String): String {
        val p = rawPosition.lowercase()
        if (p.isBlank()) return "Otro"
        return when {
            p.contains("portero") || p.contains("arquero") || p.contains("guardameta") ->
                "Arquero"
            p.contains("lateral izquierdo") || p.contains("lateral izq") ->
                "Lateral Izquierdo"
            p.contains("lateral derecho") || p.contains("lateral der") ->
                "Lateral Derecho"
            p.contains("mediocentro ofensivo") || p.contains("enganche") || p.contains("mediapunta") ->
                "Mediocentro Ofensivo"
            p.contains("extremo izquierdo") || p.contains("extremo izq") ->
                "Extremo Izquierdo"
            p.contains("extremo derecho") || p.contains("extremo der") ->
                "Extremo Derecho"
            p.contains("delantero centro") || p.contains("ariete") || p.contains("centrodelantero") ->
                "Delantero Centro"
            p.contains("pivote") || p.contains("mediocentro defensivo") ->
                "Pivote"
            p.contains("defensa central") || p.contains("defensa") ->
                "Defensa Central"
            p.contains("mediocentro") || p.contains("centrocampista") ->
                "Mediocentro"
            else -> "Otro"
        }
    }

    private fun findPosition(row: Element): String {
        val direct = row.selectFirst(
            ".tabellenname .text-left, .player_data .text-left, .position .text-left, .hauptlink .text-left"
        )?.text()?.trim().orEmpty()
        if (direct.isNotEmpty()) return direct

        // Fallback por palabras clave (es/en), textos cortos de la fila.
        val keywords = listOf(
            "portero", "arquero", "guardameta", "defensa", "defensor", "mediocampista", "mediocampo",
            "mediocentro", "centrocampista", "mediapunta", "lateral", "pivote",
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

    /** URL del perfil del club: href del link al club en la celda del club. */
    private fun findClubUrl(row: Element): String {
        val href = row.selectFirst("a[href*='/startseite/verein/']")?.attr("href").orEmpty()
        return if (href.isBlank()) "" else absolutize(href)
    }

    /**
     * Escudo del club: img con src /wappen/ dentro de la fila (en detailsuche
     * viene sin clase, solo con title=club). Se sube verysmall/small a
     * medium (existe en la CDN, verificado); la UI degrada si falla.
     */
    private fun findClubLogo(row: Element): String {
        val img = row.selectFirst("img[src*='/wappen/']") ?: return ""
        val raw = absolutize(img.attr("abs:src").ifEmpty { img.attr("src") })
        return raw
            .replace("/wappen/verysmall/", "/wappen/medium/")
            .replace("/wappen/small/", "/wappen/medium/")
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

    /**
     * Parsea la respuesta JSON de /ceapi/performance-game/{playerId} y la
     * agrega por competición (partidos jugados, goles, asistencias, minutos).
     * Ignora los partidos en los que el jugador no participó (lesión/suspensión).
     */
    private fun parsePlayerStatsJson(body: String): JSArray {
        val result = JSArray()
        val json = try {
            JSObject(body)
        } catch (e: Exception) {
            Log.w(TAG, "JSON de performance-game inválido: ${e.message}")
            return result
        }
        val data = json.optJSONObject("data") ?: return result
        val perf = data.optJSONArray("performance") ?: return result

        val matchesMap = linkedMapOf<String, Int>()
        val goalsMap = linkedMapOf<String, Int>()
        val assistsMap = linkedMapOf<String, Int>()
        val minutesMap = linkedMapOf<String, Int>()
        val order = mutableListOf<String>()

        for (i in 0 until perf.length()) {
            val game = perf.optJSONObject(i) ?: continue
            val gi = game.optJSONObject("gameInformation") ?: continue
            val compId = gi.optString("competitionId")
            if (compId.isEmpty()) continue
            val stats = game.optJSONObject("statistics") ?: continue
            val general = stats.optJSONObject("generalStatistics")
            val partState = general?.optString("participationState").orEmpty()
            if (partState != "played") continue

            val goalStats = stats.optJSONObject("goalStatistics")
            val goals = goalStats?.optInt("goalsScoredTotal", 0) ?: 0
            val assists = goalStats?.optInt("assists", 0) ?: 0
            val pt = stats.optJSONObject("playingTimeStatistics")
            val minutes = pt?.optInt("playedMinutes", 0) ?: 0

            if (!matchesMap.containsKey(compId)) {
                order.add(compId)
                matchesMap[compId] = 0
                goalsMap[compId] = 0
                assistsMap[compId] = 0
                minutesMap[compId] = 0
            }
            matchesMap[compId] = matchesMap[compId]!! + 1
            goalsMap[compId] = goalsMap[compId]!! + goals
            assistsMap[compId] = assistsMap[compId]!! + assists
            minutesMap[compId] = minutesMap[compId]!! + minutes
        }

        for (compId in order) {
            val m = matchesMap[compId] ?: 0
            val gl = goalsMap[compId] ?: 0
            val as_ = assistsMap[compId] ?: 0
            val min = minutesMap[compId] ?: 0
            if (m == 0 && gl == 0 && as_ == 0 && min == 0) continue

            val stat = JSObject()
            stat.put("competition", competitionName(compId))
            stat.put("matches", m.toString())
            stat.put("goals", gl.toString())
            stat.put("assists", as_.toString())
            stat.put("minutes", min.toString())
            result.put(stat)
        }
        return result
    }

    /** Nombre legible de una competición TM (con caché en memoria). */
    private fun competitionName(id: String): String {
        competitionNameCache[id]?.let { return it }
        var name = id
        try {
            val body = fetchText("https://tmapi.transfermarkt.technology/competition/$id")
            val json = JSObject(body)
            val data = json.optJSONObject("data")
            val n = data?.optString("name").orEmpty()
            if (n.isNotEmpty()) name = n
        } catch (e: Exception) {
            Log.w(TAG, "No se pudo obtener nombre de competición $id: ${e.message}")
        }
        competitionNameCache[id] = name
        return name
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
    // Parseo de reporte de partido (spielbericht)
    //
    // Estructura real (verificada contra spielbericht/984055):
    // - Secciones por h2.content-box-headline dentro de div.box:
    //   "Goles", "Penaltis fallados", "Cambios", "Amonestaciones"
    //   (Cronología es solo la línea visual #sb-zeitleiste).
    // - Evento: li.sb-aktion-heim/gast > div.sb-aktion con
    //   .sb-aktion-aktion (texto + links al jugador), .sb-aktion-wappen
    //   (escudo/equipo) y spans .sb-aktion-wechsel-ein/-aus en cambios.
    // - El minuto EXACTO no está en texto en las cajas: la timeline lo
    //   codifica con style="left: X%" (minuto = X% * 90/100, permite >90
    //   para tiempo añadido) e icono por tipo (sb-gelb/sb-rot/sb-wechsel/
    //   sb-11m). Se empareja por orden dentro de (lado, tipo).
    // - Esta página NO trae imágenes de banderas: el filtro argentino usa
    //   los IDs de perfil cruzados con la caché del ranking, más el flag
    //   por title="Argentina" si un layout futuro lo incluye.
    // ------------------------------------------------------------------

    private fun parseMatchEvents(
        document: Document,
        argentinePlayerIds: Set<String>,
    ): MatchParseResult {
        val filtered = JSArray()
        var totalFound = 0
        val timelineMinutes = timelineMinutesByKey(document)

        fun pollMinute(side: String, kind: String): String {
            val queue = timelineMinutes["$side:$kind"] ?: return ""
            val minute = queue.removeFirstOrNull() ?: return ""
            return formatMatchMinute(minute)
        }

        for (h2 in document.select("h2.content-box-headline")) {
            val kind = matchSectionKind(h2.text().trim().lowercase()) ?: continue
            val box = sectionBox(h2) ?: continue

            for (li in box.select("li.sb-aktion-heim, li.sb-aktion-gast")) {
                totalFound++
                val side = if (li.hasClass("sb-aktion-heim")) "home" else "away"
                val aktion = li.selectFirst(".sb-aktion-aktion")
                val detail = aktion?.text()?.trim()?.replace(Regex("""\s+"""), " ").orEmpty()
                val team = li.selectFirst(".sb-aktion-wappen img")?.attr("title")?.trim().orEmpty()
                val minuteText = Regex("""(\d+(?:\+\d+)?')""")
                    .find(li.text())?.groupValues?.get(1).orEmpty()
                val minute = pollMinute(side, kind).ifEmpty { minuteText }

                val ev = JSObject()
                val isArgentine: Boolean
                when (kind) {
                    "sub" -> {
                        val inPlayer = eventPlayer(
                            li.selectFirst(".sb-aktion-wechsel-ein a[href*='/spieler/']")
                        )
                        val outPlayer = eventPlayer(
                            li.selectFirst(".sb-aktion-wechsel-aus a[href*='/spieler/']")
                        )
                        val main = inPlayer ?: outPlayer
                        ev.put("type", "substitution")
                        ev.put("playerName", main?.name.orEmpty())
                        ev.put("playerId", main?.id.orEmpty())
                        ev.put("playerUrl", main?.url.orEmpty())
                        ev.put("playerIn", inPlayer?.name.orEmpty())
                        ev.put("playerInId", inPlayer?.id.orEmpty())
                        ev.put("playerOut", outPlayer?.name.orEmpty())
                        ev.put("playerOutId", outPlayer?.id.orEmpty())
                        isArgentine = hasArgentinaFlag(li) ||
                            (inPlayer != null && inPlayer.id in argentinePlayerIds) ||
                            (outPlayer != null && outPlayer.id in argentinePlayerIds)
                    }
                    "penalty" -> {
                        val player = firstEventPlayer(aktion ?: li)
                        ev.put("type", "missed_penalty")
                        ev.put("playerName", player?.name.orEmpty())
                        ev.put("playerId", player?.id.orEmpty())
                        ev.put("playerUrl", player?.url.orEmpty())
                        isArgentine = hasArgentinaFlag(li) ||
                            (player != null && player.id in argentinePlayerIds)
                    }
                    else -> { // "card" (amonestaciones)
                        val player = firstEventPlayer(aktion ?: li)
                        val isRed = detail.contains("roja", ignoreCase = true) ||
                            li.selectFirst(".sb-rot") != null
                        ev.put("type", if (isRed) "red_card" else "yellow_card")
                        ev.put("playerName", player?.name.orEmpty())
                        ev.put("playerId", player?.id.orEmpty())
                        ev.put("playerUrl", player?.url.orEmpty())
                        isArgentine = hasArgentinaFlag(li) ||
                            (player != null && player.id in argentinePlayerIds)
                    }
                }
                ev.put("minute", minute)
                ev.put("team", team)
                ev.put("teamSide", side)
                ev.put("detail", detail)
                if (isArgentine) filtered.put(ev)
            }
        }
        return MatchParseResult(filtered, totalFound)
    }

    private fun matchSectionKind(titleLower: String): String? = when {
        titleLower.contains("penaltis fallados") || titleLower.contains("penales fallados") ||
            titleLower.contains("missed penalt") || titleLower.contains("verschossene") -> "penalty"
        titleLower.contains("cambios") || titleLower.contains("substitution") ||
            titleLower.contains("auswechslung") -> "sub"
        titleLower.contains("amonestaciones") || titleLower.contains("bookings") ||
            titleLower.contains("tarjetas") || titleLower.contains("verwarnung") -> "card"
        else -> null
    }

    private fun sectionBox(h2: Element): Element? {
        var el: Element? = h2.parent()
        var hops = 0
        while (el != null && hops++ < 5) {
            if (el.hasClass("box")) return el
            el = el.parent()
        }
        return h2.parent()
    }

    /**
     * Cabecera del partido (para el ELO de equipos):
     * - Equipos: links .sb-vereinslink de la timeline (orden local/visitante),
     *   id desde /verein/{id} del href, nombre desde title.
     * - Marcador final: div.sb-endstand ("2:0"); null si no está (no jugado).
     * - Fecha: dd/mm/aaaa del <title> (el de .sb-spieldaten trae año de 2
     *   dígitos y puede diferir por zona horaria); se devuelve ISO yyyy-MM-dd.
     */
    private fun parseMatchHeader(document: Document): MatchHeader {
        val teamLinks = document.select("#sb-zeitleiste .sb-vereinslink")
        fun teamAt(index: Int): Pair<String, String> {
            val link = teamLinks.getOrNull(index) ?: return "" to ""
            val id = Regex("""/verein/(\d+)""").find(link.attr("href"))?.groupValues?.get(1).orEmpty()
            val name = link.attr("title").trim().ifEmpty { link.text().trim() }
            return id to name
        }
        val (homeId, homeName) = teamAt(0)
        val (awayId, awayName) = teamAt(1)

        // sb-endstand trae el marcador directo ("2:0") más el medio tiempo
        // en un hijo ("(0:0)"): hay que usar ownText, no text() completo.
        val scoreEl = document.selectFirst(".sb-endstand")
        val scoreText = scoreEl?.ownText()?.trim().orEmpty()
            .ifEmpty { scoreEl?.text().orEmpty() }
        val score = Regex("""(\d+):(\d+)""").find(scoreText)
        val homeGoals = score?.groupValues?.get(1)?.toIntOrNull()
        val awayGoals = score?.groupValues?.get(2)?.toIntOrNull()

        val formatter = DateTimeFormatter.ofPattern("dd/MM/yyyy")
        val dateIso = Regex("""\d{2}/\d{2}/\d{4}""").find(document.title())?.value?.let { text ->
            try {
                LocalDate.parse(text, formatter).toString()
            } catch (e: Exception) {
                ""
            }
        }.orEmpty()

        return MatchHeader(homeId, homeName, awayId, awayName, homeGoals, awayGoals, dateIso)
    }

    /**
     * Minutos de la línea de tiempo visual (#sb-zeitleiste), agrupados por
     * "lado:tipo" en orden cronológico. left% -> minuto = round(% * 90 / 100)
     * (ej. 103,33% -> 93 -> "90+3'").
     */
    private fun timelineMinutesByKey(document: Document): MutableMap<String, ArrayDeque<Int>> {
        val map = mutableMapOf<String, ArrayDeque<Int>>()
        val timeline = document.selectFirst("#sb-zeitleiste") ?: return map
        for (bar in timeline.select(".sb-leiste-heim, .sb-leiste-gast")) {
            val side = if (bar.hasClass("sb-leiste-heim")) "home" else "away"
            for (ev in bar.select(".sb-leiste-ereignis")) {
                val iconClass = ev.selectFirst("span.sb-sprite")?.className().orEmpty()
                val kind = when {
                    iconClass.contains("sb-wechsel") -> "sub"
                    iconClass.contains("sb-gelb") || iconClass.contains("sb-rot") -> "card"
                    iconClass.contains("sb-11m") || iconClass.contains("elfmeter") -> "penalty"
                    else -> continue
                }
                val pct = Regex("""left:\s*([\d.]+)%""")
                    .find(ev.attr("style"))?.groupValues?.get(1)?.toDoubleOrNull()
                    ?: continue
                val minute = (pct * 90.0 / 100.0 + 0.5).toInt()
                map.getOrPut("$side:$kind") { ArrayDeque() }.addLast(minute)
            }
        }
        return map
    }

    private fun formatMatchMinute(minute: Int): String =
        if (minute > 90) "90+${minute - 90}'" else "$minute'"

    private fun eventPlayer(link: Element?): EventPlayer? {
        if (link == null) return null
        // El link puede ser solo la foto (sin texto): el nombre va en el
        // title/alt del <img> interno (caso penaltis fallados).
        val name = link.text().trim()
            .ifEmpty { link.attr("title").trim() }
            .ifEmpty {
                link.selectFirst("img")?.let { img ->
                    img.attr("title").trim().ifEmpty { img.attr("alt").trim() }
                }.orEmpty()
            }
        val href = link.attr("href")
        val id = Regex("""/spieler/(\d+)""").find(href)?.groupValues?.get(1).orEmpty()
        return EventPlayer(name, id, absolutize(href))
    }

    private fun firstEventPlayer(container: Element): EventPlayer? = eventPlayer(
        container.selectFirst("a[href*='/profil/spieler/'], a[href*='/leistungsdatendetails/spieler/']")
    )

    private fun hasArgentinaFlag(el: Element): Boolean =
        el.select("img").any { img ->
            img.attr("title").equals("Argentina", ignoreCase = true) ||
                img.attr("alt").equals("Argentina", ignoreCase = true)
        }

    /** IDs de perfil (jugadores argentinos) desde la caché nativa del ranking. */
    private fun rankingArgentineIds(): Set<String> {
        val players = readCache(null)?.optJSONArray("players") ?: return emptySet()
        val ids = mutableSetOf<String>()
        for (i in 0 until players.length()) {
            val url = players.optJSONObject(i)?.optString("profileUrl").orEmpty()
            Regex("""/spieler/(\d+)""").find(url)?.let { ids += it.groupValues[1] }
        }
        return ids
    }

    // ------------------------------------------------------------------
    // Parseo del spielplan de un club (últimos partidos jugados)
    //
    // Estructura real (verificada contra atletico-madrid/spielplan/verein/13):
    // - Mezcla tiras de forma reciente y fixtures por competencia; TODOS los
    //   anchors a /spielbericht/ sirven, también de partidos futuros.
    // - Partido jugado = su fila tiene una celda con marcador "2:1"
    //   (los futuros traen "-:-"). La fecha sale de la celda dd/mm/aaaa.
    // - Se ordena por fecha real (no por orden DOM: la página mezcla
    //   competencias) y se devuelven los N más recientes en orden cronológico.
    // ------------------------------------------------------------------

    private fun parseRecentMatches(document: Document, limit: Int): List<String> {
        val scoreRegex = Regex("""\d+:\d+""")
        val dateRegex = Regex("""\d{2}/\d{2}/\d{4}""")
        val dateFormatter = DateTimeFormatter.ofPattern("dd/MM/yyyy")
        val byUrl = LinkedHashMap<String, MatchCandidate>()

        val anchors = document.select("a[href*='/spielbericht/index/spielbericht/']")
        for ((index, anchor) in anchors.withIndex()) {
            val url = absolutize(anchor.attr("href"))
            if (byUrl.containsKey(url)) continue

            var row: Element? = anchor.parent()
            while (row != null && row.tagName() != "tr") {
                row = row.parent()
            }
            if (row == null) continue

            // Jugado = el anchor al reporte muestra marcador "2:0".
            // Ojo: la celda de hora ("16:00") también matchea \d+:\d+ pero
            // no es un link; y los futuros enlazan con texto "-:-".
            val hasScore = row.select("> td a[href*='/spielbericht/index/spielbericht/']")
                .any { anchor -> scoreRegex.matches(anchor.text().trim()) }
            if (!hasScore) continue

            val dateText = dateRegex.find(row.text())?.value
            val date = dateText?.let { text ->
                try {
                    LocalDate.parse(text, dateFormatter)
                } catch (e: Exception) {
                    null
                }
            }
            byUrl[url] = MatchCandidate(url, date, index)
        }

        val newestFirst = byUrl.values.sortedWith(
            compareBy<MatchCandidate> { it.date == null }
                .thenByDescending { it.date }
                .thenByDescending { it.domIndex }
        )
        return newestFirst.take(limit)
            .sortedWith(
                compareBy<MatchCandidate> { it.date == null }
                    .thenBy { it.date }
                    .thenBy { it.domIndex }
            )
            .map { it.url }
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

    // Caché de eventos por partido: mismas prefs, claves propias
    // (match_<sha256(url)>), mismo TTL de 24 h. Los reportes no cambian.

    private fun saveMatchCache(matchUrl: String, data: JSObject) {
        val key = statsCacheKey(matchUrl)
        prefs().edit()
            .putString(MATCH_CACHE_PREFIX + key, data.toString())
            .putLong(MATCH_CACHE_TS_PREFIX + key, System.currentTimeMillis())
            .apply()
        Log.d(TAG, "Eventos guardados en caché local")
    }

    private fun readMatchCache(matchUrl: String, maxAgeMs: Long?): JSObject? {
        val key = statsCacheKey(matchUrl)
        val store = prefs()
        val ts = store.getLong(MATCH_CACHE_TS_PREFIX + key, 0L)
        if (ts == 0L) return null

        if (maxAgeMs != null && System.currentTimeMillis() - ts > maxAgeMs) {
            return null
        }

        val raw = store.getString(MATCH_CACHE_PREFIX + key, null) ?: return null
        return try {
            val cached = JSObject(raw)
            val events = cached.optJSONArray("events")
            if (events == null || events.length() == 0) {
                store.edit()
                    .remove(MATCH_CACHE_PREFIX + key)
                    .remove(MATCH_CACHE_TS_PREFIX + key)
                    .apply()
                return null
            }
            cached
        } catch (e: Exception) {
            Log.w(TAG, "Caché de eventos corrupta, se descarta", e)
            store.edit()
                .remove(MATCH_CACHE_PREFIX + key)
                .remove(MATCH_CACHE_TS_PREFIX + key)
                .apply()
            null
        }
    }

    // Caché de partidos recientes por club+limit (misma prefs/TTL).

    private fun recentCacheKey(spielplanUrl: String, limit: Int): String =
        statsCacheKey("$spielplanUrl#limit=$limit")

    private fun saveRecentCache(spielplanUrl: String, limit: Int, data: JSObject) {
        val key = recentCacheKey(spielplanUrl, limit)
        prefs().edit()
            .putString(RECENT_CACHE_PREFIX + key, data.toString())
            .putLong(RECENT_CACHE_TS_PREFIX + key, System.currentTimeMillis())
            .apply()
        Log.d(TAG, "Partidos recientes guardados en caché local")
    }

    private fun readRecentCache(spielplanUrl: String, limit: Int, maxAgeMs: Long?): JSObject? {
        val key = recentCacheKey(spielplanUrl, limit)
        val store = prefs()
        val ts = store.getLong(RECENT_CACHE_TS_PREFIX + key, 0L)
        if (ts == 0L) return null

        if (maxAgeMs != null && System.currentTimeMillis() - ts > maxAgeMs) {
            return null
        }

        val raw = store.getString(RECENT_CACHE_PREFIX + key, null) ?: return null
        return try {
            val cached = JSObject(raw)
            val matches = cached.optJSONArray("matches")
            if (matches == null || matches.length() == 0) {
                store.edit()
                    .remove(RECENT_CACHE_PREFIX + key)
                    .remove(RECENT_CACHE_TS_PREFIX + key)
                    .apply()
                return null
            }
            cached
        } catch (e: Exception) {
            Log.w(TAG, "Caché de partidos recientes corrupta, se descarta", e)
            store.edit()
                .remove(RECENT_CACHE_PREFIX + key)
                .remove(RECENT_CACHE_TS_PREFIX + key)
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
