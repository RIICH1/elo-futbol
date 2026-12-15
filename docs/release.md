# Publicación de releases (auto en cada push a main)

Cada **`Commit & Push` a `main`** publica automáticamente una versión nueva: GitHub Actions calcula el siguiente número (regla literal), crea el **tag sin `v`**, commitea el bump, compila el APK firmado y lo adjunta al Release. No hay que bumpear versiones ni compilar localmente.

## Flujo

1. Hacés tus cambios y hacés **Commit & Push** a `main`.
2. GitHub Actions (`.github/workflows/release.yml`):
   - Detecta el **último tag semántico** `X.Y.Z` (desde `origin`, ignora tags no numéricos, compara por **valor numérico**).
   - Calcula la **próxima** versión con la regla literal.
   - Verifica que el tag no exista; si existe, **aborta sin publicar**.
   - Actualiza `package.json` (`version`) y `android/app/build.gradle` (`versionName` y `versionCode` +1).
   - Commitea `chore: release <next>` (autor `github-actions[bot]`) y hace push a `main`.
   - Crea y hace push del **tag sin `v`** (`<next>`).
   - Compila el APK firmado (`npm run cap:sync` + `./gradlew assembleRelease`) con los secrets.
   - Nombra el APK `elo-futbol-<next>.apk` y crea el Release adjuntando **solo el APK**.
   - Verifica que el asset quedó subido y que `releases/latest` es `<next>`.
3. En el celular: **Config → BUSCAR ACTUALIZACIONES** → instalar.

### Antirépetición / bucles

- Si el commit entrante ya es un bump automático (`chore: release X.Y.Z`), el workflow **sale sin hacer nada** (evita bucle).
- Si el tag calculado **ya existe**, aborta sin crear el Release.
- `concurrency` agrupa por ref y no cancela ejecuciones en curso.

> Nota: como el bump lo commitea el bot con mensaje `chore: release X.Y.Z`, ese push re-dispara el workflow, pero el guard de loop lo detiene. La publicación real es la del push **original** (el que trae tus cambios), que corre antes de crear el tag.

## Regla de versionado (estricta, Opción A)

- `X.Y.Z` con **Y y Z de un solo dígito (0–9)**; X sin límite.
- Secuencia: `1.0.0 → 1.0.1 → … → 1.0.9 → 1.1.0 → … → 1.9.9 → 2.0.0 → …`
- Se calcula **siempre ignorando los tags legados** que no cumplen el patrón estricto `^\d+\.\d\.\d$` (p. ej. `1.2.10`–`1.2.20`, que tienen Z de dos dígitos, y `1.2.7-release`). Esos quedan en el historial pero no se usan para calcular.
- Con el último tag conforme (`1.2.9`), la próxima versión es **`1.3.0`**.
- Cálculo: `Z<9 → Z+1`; `Z=9 & Y<9 → Y+1, Z=0`; `Y=9 & Z=9 → X+1, Y=0, Z=0`.
- El parseo y cálculo se hacen en **Node** (en el runner), no con `IFS`/`read` de bash, para evitar splits vacíos. Se valida `NEXT` contra el patrón estricto y que no exista como tag antes de commiteear/crear tag; si algo falla, **aborta sin crear commit/tag inválido**.
- **Tags sin `v`**, coincidentes con el `versionName` del APK (`elo-futbol-<next>.apk`).
- `versionCode` siempre creciente (+1 en cada release).

## Secrets (una sola vez, en GitHub)

Settings → Secrets and variables → Actions → **New repository secret**:

| Secret | Descripción |
|---|---|
| `KEYSTORE_BASE64` | Keystore de release en base64 |
| `KEYSTORE_PASSWORD` | Password del store |
| `KEY_ALIAS` | Alias de la clave |
| `KEY_PASSWORD` | Password de la clave |

Generar el base64 desde PowerShell (sin dejar el archivo en el repo):

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\ruta\elo-futbol-release.keystore")) | Set-Clipboard
```

Si falta algún secret, el workflow falla en "Preparar keystore" a propósito (no compila un APK no firmado).

## Firma: dos vías, nunca en el repo

- **CI (release):** secrets de arriba (prioridad).
- **Desarrollo local:** `android/local.properties` (gitignored) con `RELEASE_STORE_FILE`, `RELEASE_STORE_PASSWORD`, `RELEASE_KEY_ALIAS`, `RELEASE_KEY_PASSWORD`. `build.gradle` acepta ambas; la env tiene prioridad.

## Importante: misma keystore = actualización in-place

Android actualiza in-place solo si el APK nuevo está firmado con **la misma keystore** que la instalada. Si usás una keystore nueva, el celular instala como app nueva (borra datos). Usá siempre la misma keystore de release.

## Repo: sin .apk ni .keystore

- `*.apk`, `*.keystore`, `*.jks` y `android/app/build/` están en `.gitignore`.
- El APK viejo `elo-futbol-1.2.8.apk` fue destrackeado (`git rm --cached`).
- Verificar antes de pushear: `git ls-files "*.apk" "*.keystore"` debe devolver vacío.

## Notas técnicas

- El workflow usa una **salida canónica `next`** (`id: ver` → `steps.ver.outputs.next`) en todos los pasos (commit, tag, APK, release). No se pasan versiones por variables de shell entre steps.
- El cálculo de la versión se basa **siempre en el último tag semántico de `origin`** (no en `versionName` de `build.gradle`), para no desfasar si un bump quedó sin tag.
- Si el tag calculado ya existe, el workflow aborta sin publicar.
- Runner `ubuntu-latest`: **Node 24** (Capacitor CLI 9.x requiere Node >=24; con Node 20 el `cap sync` falla con "requires NodeJS >=24.0.0"), JDK 17 (temurin) y Android SDK vía `android-actions/setup-android@v3` (solo `platform-tools`; `log-accepted-android-sdk-licenses: false`). Ojo: la acción se nombra con `android-actions/` (plural y con guion); `android/setup-android` no existe.
- Errores comunes:
  - `fatal: '' is not a valid tag name` / `versión calculada inválida: '.'` → el parseo del tag fallaba (tags legados `1.2.10`–`1.2.20` con Z multi-dígito y split bash frágil). Corregido con Opción A: se filtran solo tags estrictos `^\d+\.\d\.\d$` y el cálculo es en Node; aborta sin commit/tag si `NEXT` no es válido o ya existe.
  - `Unable to resolve action android/setup-android` → nombre incorrecto; usar `android-actions/setup-android`.
  - `non-fast-forward` al pushear el bump → `main` divergió (p. ej. commit de release previo); forzar `git push --force origin main:main` solo si el commit remoto a descartar es sin tag/sin release.
- El bump de gradle se hace con `node` (regex sobre `versionCode`/`versionName`).