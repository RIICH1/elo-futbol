package com.elofutbol.plugins

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import android.util.Log
import androidx.core.content.FileProvider
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.util.concurrent.TimeUnit

/**
 * Plugin nativo de auto-actualización desde GitHub Releases.
 *
 * Métodos:
 *  - downloadApk(url, fileName?): descarga el APK con OkHttp a
 *    cacheDir/updates (archivo .part hasta completar, recién ahí se
 *    renombra) y emite eventos "downloadProgress" a JS.
 *  - canInstallPackages(): ¿el usuario dio permiso para instalar
 *    desde fuentes desconocidas (Android 8+)?
 *  - openInstallPermissionSettings(): abre el ajuste del sistema para
 *    conceder ese permiso a esta app.
 *  - installApk(path): abre el instalador del sistema vía FileProvider.
 *    Android siempre pide confirmación del usuario: no hay instalación
 *    silenciosa para apps de terceros.
 *
 * Requisito: el APK nuevo debe estar firmado con la MISMA keystore
 * que la versión instalada, o Android rechazará la actualización.
 */
@CapacitorPlugin(name = "ApkUpdater")
class ApkUpdaterPlugin : Plugin() {

    companion object {
        private const val TAG = "ApkUpdater"
        private const val UPDATES_DIR = "updates"
        private const val DEFAULT_APK_NAME = "elo-futbol-update.apk"
        private const val APK_MIME = "application/vnd.android.package-archive"
        private const val TIMEOUT_S = 60L
        private const val BUFFER_SIZE = 8 * 1024
    }

    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(TIMEOUT_S, TimeUnit.SECONDS)
            .readTimeout(TIMEOUT_S * 5, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .build()
    }

    private val scope = CoroutineScope(
        Dispatchers.IO + CoroutineExceptionHandler { _, e ->
            Log.e(TAG, "Excepción no capturada en coroutine", e)
        }
    )

    // ------------------------------------------------------------------
    // Descarga
    // ------------------------------------------------------------------

    /**
     * @param call.url URL directa del APK (browser_download_url de GitHub).
     * @param call.fileName opcional; por defecto "elo-futbol-update.apk".
     * Resuelve { path, fileName, sizeBytes }. Evento "downloadProgress":
     * { progress (0..100 o -1 si no se conoce), downloadedBytes, totalBytes }.
     */
    @PluginMethod
    fun downloadApk(call: PluginCall) {
        val url = call.getString("url")
        if (url.isNullOrBlank()) {
            call.reject("downloadApk: falta el parámetro 'url'", "INVALID_ARG")
            return
        }
        val fileName = sanitizeFileName(call.getString("fileName"))

        scope.launch {
            try {
                val result = downloadToCache(url, fileName)
                withContext(Dispatchers.Main) { call.resolve(result) }
            } catch (e: Exception) {
                Log.e(TAG, "Error al descargar APK: ${e.message}", e)
                withContext(Dispatchers.Main) {
                    call.reject("No se pudo descargar el APK: ${e.message}", "DOWNLOAD_ERROR")
                }
            }
        }
    }

    private fun downloadToCache(url: String, fileName: String): JSObject {
        val dir = File(context.cacheDir, UPDATES_DIR).apply { mkdirs() }
        val outFile = File(dir, fileName)
        val partFile = File(dir, "$fileName.part")
        if (partFile.exists()) partFile.delete()

        val request = Request.Builder()
            .url(url)
            .header(
                "User-Agent",
                "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0 Safari/537.36"
            )
            .header("Accept", APK_MIME)
            .get()
            .build()

        httpClient.newCall(request).execute().use { response ->
            if (!response.isSuccessful) {
                throw IOException("HTTP ${response.code} al descargar el APK")
            }
            val body = response.body ?: throw IOException("Respuesta sin cuerpo")

            val total = body.contentLength() // -1 si el servidor no lo manda
            var downloaded = 0L
            var lastPercent = -1

            body.byteStream().use { input ->
                FileOutputStream(partFile).use { output ->
                    val buffer = ByteArray(BUFFER_SIZE)
                    while (true) {
                        val read = input.read(buffer)
                        if (read == -1) break
                        output.write(buffer, 0, read)
                        downloaded += read

                        val percent = if (total > 0) {
                            (downloaded * 100 / total).toInt()
                        } else {
                            -1
                        }
                        if (percent != lastPercent) {
                            lastPercent = percent
                            emitProgress(percent, downloaded, total)
                        }
                    }
                    output.flush()
                }
            }

            emitProgress(if (total > 0) 100 else -1, downloaded, total)
            if (downloaded == 0L) throw IOException("APK vacío (0 bytes)")

            // Descarga completa y verificada por tamaño > 0: publicar.
            if (outFile.exists()) outFile.delete()
            if (!partFile.renameTo(outFile)) {
                partFile.copyTo(outFile, overwrite = true)
                partFile.delete()
            }

            val result = JSObject()
            result.put("path", outFile.absolutePath)
            result.put("fileName", outFile.name)
            result.put("sizeBytes", outFile.length())
            return result
        }
    }

    private fun emitProgress(progress: Int, downloaded: Long, total: Long) {
        val data = JSObject()
        data.put("progress", progress)
        data.put("downloadedBytes", downloaded)
        data.put("totalBytes", total)
        notifyListeners("downloadProgress", data)
    }

    /** Solo el nombre base, sin rutas; ext .apk garantizada. */
    private fun sanitizeFileName(raw: String?): String {
        val base = raw?.substringAfterLast('/')?.substringAfterLast('\\')?.trim()
        if (base.isNullOrEmpty()) return DEFAULT_APK_NAME
        return if (base.lowercase().endsWith(".apk")) base else "$base.apk"
    }

    // ------------------------------------------------------------------
    // Instalación
    // ------------------------------------------------------------------

    /** Android 8+ (minSdk 26): permiso por-app para fuentes desconocidas. */
    @PluginMethod
    fun canInstallPackages(call: PluginCall) {
        val result = JSObject()
        result.put("canInstall", context.packageManager.canRequestPackageInstalls())
        call.resolve(result)
    }

    /** Abre el ajuste del sistema donde el usuario concede el permiso. */
    @PluginMethod
    fun openInstallPermissionSettings(call: PluginCall) {
        try {
            val intent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${context.packageName}")
            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            call.resolve(JSObject())
        } catch (e: Exception) {
            Log.e(TAG, "No se pudo abrir el ajuste de instalación", e)
            call.reject("No se pudo abrir el ajuste de instalación", "SETTINGS_ERROR")
        }
    }

    /**
     * Abre el instalador del sistema para el APK en [path].
     * Si falta el permiso de instalación, resuelve { success:false,
     * canInstall:false } sin lanzar intent (la UI abre los ajustes).
     */
    @PluginMethod
    fun installApk(call: PluginCall) {
        val path = call.getString("path")
        if (path.isNullOrBlank()) {
            call.reject("installApk: falta el parámetro 'path'", "INVALID_ARG")
            return
        }

        val result = JSObject()
        val canInstall = context.packageManager.canRequestPackageInstalls()
        result.put("canInstall", canInstall)

        if (!canInstall) {
            result.put("success", false)
            call.resolve(result)
            return
        }

        val file = File(path)
        if (!file.exists()) {
            call.reject("El APK descargado no existe: $path", "FILE_NOT_FOUND")
            return
        }

        try {
            val uri = FileProvider.getUriForFile(
                context,
                "${context.packageName}.fileprovider",
                file
            )
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, APK_MIME)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            result.put("success", true)
            call.resolve(result)
        } catch (e: ActivityNotFoundException) {
            Log.e(TAG, "Sin actividad para instalar el APK", e)
            call.reject("No hay un instalador disponible en este dispositivo", "NO_INSTALLER")
        } catch (e: Exception) {
            Log.e(TAG, "Error al lanzar el instalador", e)
            call.reject("No se pudo abrir el instalador: ${e.message}", "INSTALL_ERROR")
        }
    }
}
