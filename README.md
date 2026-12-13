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

## Versionado y releases

Esquema **X.Y.Z**: `Y` y `Z` son de un solo dígito (0–9) y `X` no tiene límite.

```
1.0.0 → 1.0.1 → … → 1.0.9 → 1.1.0 → … → 1.9.9 → 2.0.0 → …
```

- Los tags de GitHub van **sin `v`** (`1.0.0`, nunca `v1.0.0`) y coinciden con el `versionName` del APK.
- Para publicar una versión: subir `versionName`/`versionCode` en `android/app/build.gradle` (`versionCode` siempre creciente), compilar el release firmado, crear la Release en GitHub con tag igual al `versionName` y adjuntar el APK.
- La firma de release se configura en `android/local.properties` (gitignored) y el `.keystore` tampoco se versiona. **Respaldarlos fuera del repo**: sin la misma keystore, Android no permite actualizar in-place y hay que desinstalar/reinstalar.
