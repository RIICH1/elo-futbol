# Elo Futbol

Ranking de jugadores argentinos más valiosos de Transfermarkt, en una app Android personal (Capacitor + Ionic/React) con plugin nativo en Kotlin (OkHttp + Jsoup) que hace scraping con pausas anti-bloqueo (4–8 s entre páginas, concurrencia 1) y caché local de 24 h con fallback ante HTTP 403/429/captcha.

## Requisitos

- Node.js (LTS reciente) + npm
- JDK 17
- Android SDK (con platform-tools; `npx cap run android` usa el SDK configurado en `android/local.properties`, que no se versiona)

## Comandos

```bash
npm install          # instalar dependencias JS
npm run cap:sync     # build web (tsc + Vite -> www/) + cap sync android
npx cap run android  # compilar e instalar en emulador/dispositivo
npm run cap:open     # abrir el proyecto Android en Android Studio
```

## Notas

- El APK debug se genera en `android/app/build/outputs/apk/debug/app-debug.apk`. Está en `.gitignore` (`android/app/build/`) y **no se sube al repositorio**: se regenera con cada build.
- La primera vez, el scraping puede tardar: se piden las páginas del ranking de forma secuencial con delays aleatorios de 4–8 segundos.
- Los datos se cachean por 24 horas (nativo y TypeScript); ante un bloqueo de Transfermarkt se sirven los datos cacheados sin reintentos.
