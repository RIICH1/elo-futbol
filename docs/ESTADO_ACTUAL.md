# Estado actual — Elo Futbol (14/12/2026)

## Repo
- `main` en `a4caab3`, tag `1.2.5` publicado; tag WIP `1.2.6` pusheado.
- Working tree limpio. `npm run build` OK.

## Hechos verificados
- `generate_year.cjs 2025 --force` genera **15 equipos, 2 torneos, 25 jugadores, ELO -318..597**. El "30" de conversaciones previas no está en el JSON actual; Transfermarkt devuelve 25 en la lista de valor. Para 30 hay que ampliar el límite del script (ya existe `if (seen.size >= 40) break`, pero la fuente devuelve 25).
- El escudo de Selecciones en `Home.tsx:618` usa `wappen/small/3439.png` (Argentina). Si en captura se ve Brasil, probablemente sea caché de la app/emulador o asset viejo. **No cambiar la URL sin antes loguear el `src` real renderizado.**
- `importarHistorialAnual` lee `public/historico/2025.json`, pero solo importa `elo_historico` + `elo_jugadores`; **no crea los 15 equipos en `elo_equipos`** ni importa `ligas`.
- `Home.tsx` arranca `viewMode = 'selecciones'`, pero el efecto de `?view` fuerza `'jugadores'` cuando la URL no trae query → la app abre en Jugadores.
- El componente de Selecciones tiene array literal de ligas en vez de leer `ligas` del JSON.
- El contador usa `Object.keys(playerElos)` (jugadores), no equipos.

## Pendientes inmediatos
1. Default Selecciones al abrir sin query.
2. Importación completa del JSON 2025: equipos (V-E-D, puntos, ELO) + jugadores + ligas.
3. Reemplazar datos hardcodeados de Selecciones por datos del JSON.
4. Loguear en Logcat el `src` real del escudo antes de tocar assets.
5. Publicar nueva versión con APK para probar en celular.

## Regla
No avanzar con años anteriores (2024, 2023) hasta que 2025 se vea correctamente en el celular.