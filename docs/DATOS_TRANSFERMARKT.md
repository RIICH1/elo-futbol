# Datos disponibles en Transfermarkt (guía para carga histórica)

Este documento lista qué información relevante se puede extraer de Transfermarkt por año y por jugador, para guiar el script anual `scripts/historico/generate_year.cjs`.

## 1. Tabla de posiciones y equipos (por temporada)

- **URL:** `https://www.transfermarkt.com.ar/torneo-final/tabelle/wettbewerb/{CODIGO}/saison_id/{ANIO}`
  - Ejemplo: `.../tabelle/wettbewerb/ARGC/saison_id/2025`
- **Campos extraíbles (tabla con clase `items`):**
  - Posición, Club (nombre + link con id y slug), Escudo (img src).
  - Partidos jugados (PJ), Ganados (G), Empatados (E), Perdidos (P).
  - Goles (favor:contra), Diferencia (+/-), Puntos (Ptos.).
- **Limitaciones:** Solo equipos de ese torneo. La Primera División argentina se divide en Apertura (ARG1) y Clausura (ARGC); para cobertura completa conviene scrapear ambos códigos.

## 2. Resultados de partidos

- **No hay un endpoint único** de todos los partidos de un torneo. Los partidos se listan por club:
  - URL por club: `https://www.transfermarkt.com.ar/{slug}/spielplan/verein/{clubId}/saison_id/{ANIO}`
- **Campos:** Fecha, rival, local/visitante (span title="Local"/"Visitante"), link a `spielbericht` (id de partido).
- **Marcador:** NO está en la página de schedule; hay que abrir cada `spielbericht` (muy costoso). Alternativa: aproximar ELO por temporada usando puntos finales.

## 3. Búsqueda avanzada de jugadores argentinos

- **URL:** `https://www.transfermarkt.com.ar/spieler-statistik/wertvollstespieler/marktwertetop/land_id/9/saison_id/{ANIO}`
- **Límite:** ~250 jugadores por página (paginación disponible).
- **Campos:** Nombre, edad, club, posición, valor de mercado, nacionalidad.
- **Uso:** Ranking de jugadores argentinos por año.

## 4. Plantillas de clubes por temporada (para extranjeros)

- **URL:** `https://www.transfermarkt.com.ar/{slug}/kader/verein/{clubId}/saison_id/{ANIO}`
- **Campos:** Jugador, posición, edad, nacionalidad, valor de mercado, fecha de vencimiento de contrato.
- **Uso:** Detectar extranjeros que jugaron en equipos argentinos.

## 5. Estadísticas por temporada (API JSON)

- **Endpoint:** `https://www.transfermarkt.com.ar/ceapi/performance-game/{playerId}`
- **Campos:** Por partido: competición, goles, asistencias, minutos jugados, tarjetas, posición.
- **Uso:** ELO real del jugador (eventos, minutos, rendimiento).

## 6. Evolución de valor de mercado (API JSON)

- **Endpoint:** `https://www.transfermarkt.com.ar/ceapi/marketValueDevelopment/graph/{playerId}`
- **Campos:** Fecha, valor de mercado.
- **Uso:** Detectar bajas de valor (traspaso/renovación a la baja) para ajustar ELO anual del jugador.

## 7. Limitaciones

- **Bloqueos:** Transfermarkt aplica rate-limit (403/429) y captcha. Usar delays de 4–8 s y headers de navegador.
- **Paginación:** Las listas de jugadores y partidos están paginadas; hay que iterar.
- **Datos no estructurados:** Algunos campos (V-E-D, goles) vienen embebidos en HTML, no en JSON.
- **Años viejos:** Antes de 2000 los datos son incompletos (faltan escudos, valores, etc.).
- **Torneos en curso:** El año actual puede tener datos parciales.

## 8. Códigos de competición argentinos (wettbewerb)

- `ARGC` — Torneo Clausura (fase final)
- `ARG1` — Torneo Apertura
- Otros: `AR1N` (Liga Profesional histórica), `ARY3`, etc.

## 9. Convención del script anual

- Un archivo por año: `scripts/historico/data/{anio}.json`.
- Estructura: `{ anio, equipos: [{id, nombre, escudo, v, e, d, elo}], torneos, jugadores_argentinos, jugadores_extranjeros }`.
- ELO base 0, clamp [-5000, +5000], carryover desde el año anterior.
- Checkpoint por año: si el archivo existe, no re-scrapear (salvo `--force`).
