# 📘 Sistema ELO — Elo Futbol

**Versión de referencia:** 1.2.14+ (selecciones con historia calculada)
**Estado:** ELO de selecciones nacionales corriendo en producción para Argentina (1902–2025). El resto de los sistemas (equipos de liga y jugadores) se documenta en [`sistema elo.md`](<sistema elo.md>) y sigue su propio roadmap.

---

## 1. Lo que ya corre hoy (selecciones)

### Fórmula base

```
Rn = clamp(Ro + K × factor_goles × (W − We), −5000, +5000)
We = 1 / (1 + 10^(−dr/400))
dr = Ro − Rrival + ajuste_localía
W  = 1 (victoria) · 0.5 (empate) · 0 (derrota)
```

- **Rival siempre en 0**: hoy se sigue a **una sola selección** — su rating acumula resultados contra el campo (todos los rivales valen 0 para el cálculo). Es una simplificación deliberada hasta procesar a las 50 selecciones; ver «Lo que falta» §4.3.
- **Clamp ±5000** después de cada partido. Ningún equipo real se acerca a los bordes con estos K.

### Escala

| Punto | Valor |
|---|---|
| Base / punto medio | **0** |
| Techo | **+5000** |
| Piso | **−5000** |

### K por tipo de torneo (clasificado por el nombre de la competición en TM)

| Torneo | K |
|---|---|
| Mundial (`Copa del Mundo`, `World Cup`) | **60** |
| Copa América / continental (`Copa América`, `Campeonato Sudamericano`, Eurocopa, Copa Oro, Copa Africana, Copa Asiática…) | **50** |
| Eliminatorias (`Eliminatorias Sudamericanas`, `… Qualifiers`) | **40** |
| Otros torneos (Confederaciones, CONMEBOL-UEFA, copas amistosas con nombre propio, Juegos Olímpicos…) | **30** |
| Amistosos (`Partidos amistosos`, `Friendly`) | **20** |

### Ajustes actuales

- **Localía**: `+100` al local dentro de `dr` (si la selección sigue es visitante, `−100`). En sedes neutrales TM igual marca un H/A nominal y se aplica tal cual (ver limitación en §4).
- **Diferencia de goles**: multiplicador `factor = 1` si hay empate; si no, `1 + 0.5·log2(gd)` (gd=1 → ×1,0 · gd=2 → ×1,5 · gd=3 → ×1,79 · gd=4 → ×2,0).
- **Penales**: TM publica el marcador sin penales (ej. `5:3 pen.`). Se cuenta como **victoria** (`W=1`) con la diferencia de ese marcador.
- **Prórroga**: TM incluye los goles del alargue en el marcador (ej. `1:0 pró.`). Se usa tal cual.
- **Deduplicación**: partidos repetidos en la misma página de TM (misma fecha + rival + marcador + condición) se cuentan una sola vez.

### Datos que hoy existen (Argentina)

Fuente única: `spielplan` de Transfermarkt (`verein/3437`), temporadas completas en orden cronológico ascendente, con checkpoints por temporada (`scripts/historico/generate_seleccion_argentina.cjs`).

| Dato | Valor |
|---|---|
| Rango con datos | **1902–2025** (1901 no tiene partidos en TM) |
| Partidos (PJ) | **989** |
| Victorias / Empates / Derrotas | **562 / 216 / 211** |
| Goles a favor / en contra | **1939 / 1054** |
| ELO actual | **306** |
| Máximo histórico | **317** (cierre de 2022) |
| Mínimo histórico | **−10** (cierre de 1989) |
| Desglose | 489 amistosos (K20) · 169 eliminatorias (K40) · 89 Copa América (K50) · 88 Mundiales (K60) · resto otros torneos (K30) |

Salida: `public/historico/selecciones_elo/3437.json` con `elo_actual`, `resumen` (V-E-D/PJ/GF/GC), `elo_por_anio` (ELO al cierre de cada año con partidos), `por_competencia`, `partidos` (lista completa con ΔELO por partido, ver §3) y `partidos_recientes`.

### Persistencia

- Tabla `elo_selecciones` (+ columnas `victorias`, `empates`, `derrotas`, `pj`, `gf`, `gc`, `elo_hist`, `partidos_hist`).
- `importarSelecciones()` es idempotente y **nunca pisa el ELO** salvo el bloque histórico explícito de Argentina desde `3437.json`.
- `getEloSeleccion(nombre)` devuelve el ELO actual (real para Argentina, 0 para el resto hasta procesarlas).

---

## 2. Instancia (grupos vs. eliminación directa) — ⏳ pendiente de implementar

Hoy el K depende **solo del torneo**, no de la instancia. Ganar un partido de grupos de un Mundial y una final del Mundial mueven lo mismo (salvo diferencia de goles). Eso no es justo y la mejora ya está diseñada:

**Multiplicadores propuestos sobre el K del torneo:**

| Instancia | Multiplicador |
|---|---|
| Final | **×1,5** |
| Semifinal | **×1,3** |
| Cuartos de final | **×1,2** |
| Octavos / Ronda de 16 | **×1,1** |
| Fase de grupos / ronda regular | **×1,0** |

La instancia **ya se parsea** por partido desde la celda de ronda del `spielplan` de TM (`Grupo A`, `Cuartos de final`, `Semifinales`, `Final`, …) y se guarda en cada partido del JSON. Falta aplicarla al cálculo: cuando se implemente, hay que **recalcular toda la serie** desde el checkpoint (el script ya lo soporta: no re-scrapea, recalcula desde los partidos guardados) y los valores históricos cambiarán levemente. Hasta entonces, ΔELO en la app = K de torneo × factor de goles × (W − We), sin multiplicador de instancia.

---

## 3. Cómo se ve en la app

- **Lista de Selecciones**: ordenada por ELO descendente (desempate por nombre). Argentina #1 con 306; el resto en 0 hasta procesarlas.
- **Detalle**: cabecera (escudo, nombre, confederación, FIFA, ELO en texto) → **Rendimiento histórico** (V-E-D · PJ · GF/GC + gráfica SVG 1902–2025) → **Partidos** → Plantilla → Torneos → Logros → Historia.
- **Partidos**: lista paginada (20 por vez, «Mostrar más») desde el más reciente hacia atrás, con fecha, rival, condición (local/visitante), resultado, torneo, instancia (o «—») y **ΔELO** del partido (+ verde / − rojo). El ΔELO es la variación que ese partido aplicó en el momento en que se jugó, sobre la serie tal como quedó calculada.

---

## 4. Lo que falta para que sea justo

1. **K por instancia** (§2): aplicar multiplicadores por ronda y recalcular.
2. **Penales**: hoy una serie de penales vale como victoria plena. Candidato: `W=0,75` para ganador por penales y `0,25` para el perdedor (reparto del punto), en vez de 1/0.
3. **Rivales con rating propio**: hoy todo rival vale 0, así que ganarle a Brasil y a un equipo débil mueve casi igual (solo cambia por localía y goles). Al procesar las 50 selecciones, el diseño natural es un ELO **multilateral**: el `Rrival` de cada partido sale de la serie histórica de esa rival en ese momento (interpolando entre años). Eso requiere procesar a todas y recalcular en conjunto, partido a partido a nivel global.
4. **Sede neutral**: en Mundiales/Copas América TM marca H/A nominal y hoy recibe el ±100 completo. Candidato: detectar torneos en sede neutral y anular el ajuste de localía (o reducirlo).
5. **Prórroga**: hoy el marcador con alargue vale igual que uno de 90'. Candidato: tratar el empate en 90' que se define en prórroga como victoria atenuada.
6. **Inactividad**: sin decaimiento por años sin jugar (EEUU/Argentina tuvieron años sin partidos en el medio; el rating queda congelado, lo cual es aceptable para una primera versión).

---

## 5. Reproducibilidad

```bash
# Corrida completa (o reanudación desde checkpoint) — ~10 min con delays de 3–5 s
node scripts/historico/generate_seleccion_argentina.cjs --from 1901 --to 2025
```

- Checkpoints por temporada en `scripts/historico/checkpoint/seleccion_3437.json` (gitignoreado): si TM bloquea (403/429/captcha) el script guarda y se detiene; reejecutar reanuda.
- Misma receta para otra selección: cambiar `SELECCION_ID`/slug y el archivo de salida `public/historico/selecciones_elo/{id}.json`.
