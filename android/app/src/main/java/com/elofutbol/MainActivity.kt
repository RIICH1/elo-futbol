package com.elofutbol

import android.os.Bundle
import com.elofutbol.plugins.ApkUpdaterPlugin
import com.elofutbol.plugins.TransfermarktScraperPlugin
import com.getcapacitor.BridgeActivity

/**
 * MainActivity de Elo Futbol.
 *
 * Registra el plugin nativo de Transfermarkt ANTES de crear el Bridge:
 * en Capacitor 9, BridgeActivity.onCreate() llama a load() (vía dispatch
 * virtual) y ahí se crea el Bridge y se registran los plugins. Por eso
 * el registro va en load() y no después de super.onCreate().
 */
class MainActivity : BridgeActivity() {

    private var localPluginsRegistered = false

    override fun load() {
        if (!localPluginsRegistered) {
            registerPlugin(TransfermarktScraperPlugin::class.java)
            registerPlugin(ApkUpdaterPlugin::class.java)
            localPluginsRegistered = true
        }
        super.load()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
    }
}
