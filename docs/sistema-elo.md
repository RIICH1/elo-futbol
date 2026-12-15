# 📘 Sistema ELO — Elo Futbol

**Versión de referencia:** 1.2.20 (selecciones con historia calculada; instancia aplicada)
**Estado:** ELO de selecciones nacionales corriendo en producción para **Argentina (1902–2025, ELO 314)** y **Uruguay (1902–2025, ELO 101)**. Ambos se calculan hoy en **serie individual con rival = 0** (simplificación documentada en §5). El **global multilateral (§5.2) arrancó en 1872** (primer oficial, reglas FA): procesó 1872 y 1888–1890 (4 selecciones, 19 partidos; hueco 1873–1887 aún sin cargar) y alimenta la pestaña **Base de Datos** y el ranking de Inglaterra/Escocia/Gales/Irlanda con su ELO al cierre de 1890, sin pisar las series individuales. El sistema de clubes/liga sigue su propio camino (§6).

> ⚠️ **Importante — dos enfoques distintos:** lo que hoy está calculado es una **serie individual** (una selección a la vez contra un campo que vale 0). Sirve para ver la evolución de cada selección en el tiempo, pero **no para comparar entre selecciones**. El cálculo correcto para el ranking es el **global multilateral** (§5), que aún no se ejecutó y que cambiará los números de Argentina y Uruguay.

---

## 1. Estado actual (selecciones) — serie individual

### Datos hoy existentes

Fuente única: `spielplan` de Transfermarkt (`verein/{id}`), temporadas completas en orden cronológico ascendente, con checkpoints por temporada (`scripts/historico/generate_seleccion_argentina.cjs`).

| Dato | Argentina (3437) | Uruguay (3449) |
|---|---|---|
| Rango con datos | **1902–2025** | **1902–2025** |
| Partidos (PJ) | **989** | **896** |
| Victorias / Empates / Derrotas | **562 / 216 / 211** | **400 / 196 / 300** |
| Goles a favor / en contra | **1939 / 1054** | **1466 / 1160** |
| ELO actual (serie individual) | **314** | **101** |
| Desglose K | 489 amistosos (K20) · 169 eliminatorias (K40) · 89 Copa América (K50) · 88 Mundiales (K60) · resto otros (K30) | (mismo esquema de K por torneo) |

Salida: `public/historico/selecciones_elo/{id}.json` con `elo_actual`, `resumen` (V-E-D/PJ/GF/GC), `elo_por_anio` (ELO al cierre de cada año con partidos), `por_competencia`, `partidos` (lista completa con ΔELO y `multiInstancia` por partido) y `partidos_recientes`.

### Fórmula aplicada hoy (serie individual)

```
Rn = clamp(Ro + K × instancia × factor_goles × (W − We), −5000, +5000)
We = 1 / (1 + 10^(−dr/400))
dr = Ro − Rrival + ajuste_localía        # Rrival = 0 en la serie individual
W  = 1 (victoria) · 0.5 (empate) · 0 (derrota)
```

- **Rival siempre en 0**: cada selección se sigue sola; todos sus rivales valen 0 para el cálculo. Es una simplificación deliberada hasta ejecutar el global multilateral (§5). **Consecuencia:** ganarle a Brasil y a un equipo débil mueve casi igual (solo cambia por localía y goles).
- **Clamp ±5000** después de cada partido.

### Escala

| Punto | Valor |
|---|---|
| Base / punto medio | **0** |
| Techo | **+5000** |
| Piso | **−5000** |

### K por tipo de torneo (por el nombre de la competición en TM)

| Torneo | K |
|---|---|
| Mundial (`Copa del Mundo`, `World Cup`) | **60** |
| Copa América / continental (`Copa América`, `Campeonato Sudamericano`, Eurocopa, Copa Oro, Copa Africana, Copa Asiática…) | **50** |
| Eliminatorias (`Eliminatorias Sudamericanas`, `… Qualifiers`) | **40** |
| Otros torneos (Confederaciones, CONMEBOL-UEFA, copas amistosas con nombre propio, Juegos Olímpicos…) | **30** |
| Amistosos (`Partidos amistosos`, `Friendly`) | **20** |

### Ajustes actuales

- **Localía**: `+100` al local dentro de `dr` (si la selección sigue es visitante, `−100`). En sedes neutrales TM igual marca un H/A nominal y se aplica tal cual (ver limitación en §7.4).
- **Diferencia de goles**: `factor = 1` si hay empate; si no, `1 + 0.5·log2(gd)` (gd=1 → ×1,0 · gd=2 → ×1,5 · gd=3 → ×1,79 · gd=4 → ×2,0).
- **Penales**: TM publica el marcador sin penales (ej. `5:3 pen.`). Se cuenta como **victoria** (`W=1`) con la diferencia de ese marcador.
- **Prórroga**: TM incluye los goles del alargue en el marcador (ej. `1:0 pró.`). Se usa tal cual.
- **Deduplicación**: partidos repetidos en la misma página de TM (misma fecha + rival + marcador + condición) se cuentan una sola vez.

---

## 2. Instancia (grupos vs. eliminación directa) — ✅ implementado

El K depende del torneo **y de la instancia** de cada partido. La instancia se parsea por partido desde la celda de ronda del `spielplan` de TM (`Grupo A`, `Cuartos de final`, `Semifinales`, `Final`, …) y se guarda en cada partido como `etapa`.

**Multiplicadores sobre el K del torneo:**

| Instancia | Multiplicador |
|---|---|
| Final (incl. `Final - Ida/Vuelta`, `Final de las eliminatorias`) | **×1,5** |
| Semifinales / `Semifinal - Ida/Vuelta` | **×1,3** |
| Cuartos de final | **×1,2** |
| Octavos / Ronda de 16 | **×1,1** |
| Fase de grupos / ronda regular (`Grupo A`, `Grupo 1`…) | **×1,0** |

El patrón se evalúa **por nombre de etapa**, de más específica a más genérica, para que `Octavos de final` y `Cuartos de final` no colen en el ×1,5 de una final pura. El tercer puesto se trata como ronda regular (×1,0).

El script recalcula la serie completa desde el checkpoint (sin re-scrapear); los valores históricos cambian levemente (Argentina 306 → 314, Uruguay 106 → 101). Cada partido del JSON exporta además `k` y `multiInstancia` para trazabilidad.

---

## 3. Cómo se ve en la app

- **Lista de Selecciones**: ordenada por ELO descendente (desempate por nombre). Hoy Argentina #1 con 314 y Uruguay con 101; el resto en 0 hasta procesarlas (serie individual).
- **Detalle**: cabecera (escudo, nombre, confederación, FIFA, ELO) → **Rendimiento histórico** (V-E-D · PJ · GF/GC + gráfica SVG 1902–2025) → **Partidos** → Plantilla → Torneos → Logros → Historia.
- **Partidos**: lista paginada (20 por vez, «Mostrar más») desde lo más reciente hacia atrás, con fecha, rival, condición (local/visitante), resultado, torneo, instancia (o «—») y **ΔELO** (+ verde / − rojo). El ΔELO es la variación que ese partido aplicó en el momento, sobre la serie calculada.

---

## 4. Lo que falta para que sea justo

1. **K por instancia** (§2): ✅ implementado y recalculado (Argentina 306 → 314; Uruguay 106 → 101).
2. **Penales**: hoy una serie de penales vale como victoria plena. Candidato: `W=0,75` para ganador por penales y `0,25` para el perdedor (reparto del punto), en vez de 1/0.
3. **Rivales con rating propio / cálculo global multilateral** (§5): hoy todo rival vale 0. Es el gran cambio pendiente: requiere procesar las 50 selecciones y recalcular en conjunto.
4. **Sede neutral**: en Mundiales/Copas América TM marca H/A nominal y hoy recibe el ±100 completo. Candidato: detectar torneos en sede neutral y anular/reducir el ajuste de localía.
5. **Prórroga**: hoy el marcador con alargue vale igual que uno de 90'. Candidato: tratar el empate en 90' que se define en prórroga como victoria atenuada.
6. **Inactividad**: sin decaimiento por años sin jugar (el rating queda congelado; aceptable para una primera versión).

---

## 5. Cómo sigue el ELO: de la serie individual al global multilateral

### 5.1 Serie individual (lo que hay hoy)

- Se procesa **una selección a la vez**, en orden cronológico ascendente, con **rival = 0**.
- Sirve para ver la **evolución temporal** de una selección (gráfica, ΔELO por partido, rendimiento).
- **No sirve para comparar selecciones**: como todos los rivales valen 0, Argentina 314 y Uruguay 101 no son una comparación justa entre ellos (cada uno se "jugó" contra un campo de fuerza 0).

### 5.2 Cálculo global multilateral (próximo paso, pendiente)

- **Un solo recorrido**: juntar **todos los partidos de las 50 selecciones**, ordenarlos por **fecha** y procesarlos **partido a partido**, actualizando el ELO de **ambos equipos** con su rating real (`Rrival` = la rating de la rival en ese instante).
- **Regla de tiempo: siempre del primer partido hacia adelante.** Se procesa en orden cronológico (pasado → presente). **Nunca se calcula hacia atrás**; ir hacia atrás solo sirve para **mostrar** datos históricos ya calculados, no para recalcular.
- El `Rrival` de cada partido sale de la rating de esa rival **en ese momento** (si es su primera vez que aparece, arranca en la base/0 o en un valor de arranque definido).
- **Resultado esperado:** los valores de Argentina y Uruguay **cambiarán** respecto a la serie individual (ganar a Brasil pesará distinto que ganar a un equipo débil). El **global será la fuente de verdad del ranking de Selecciones**; la serie individual quedará como vista histórica por selección.
- Implementación natural: reutilizar los JSON por selección (partidos, fechas, rivales, marcadores, instancia) como fuente de partidos, consolidar un plano global, y recalcular desde el primer partido hacia adelante. Checkpoints/JSONs actuales sirven como base; **no se pierde nada**.

**Estado de ejecución (1872 y 1888–1890, pestaña Base de Datos):** `scripts/historico/generate_base_datos_global.cjs` scrapea el `spielplan` de TM por temporada cerrando por rivales (semillas top 50 + Irlanda 3509; `--seed-ids` para acotar la cola inicial), canonicaliza cada partido (local/visitante + marcador; deduplicado fecha+par+marcador, con registro de conflictos) y corre el multilateral suma cero desde el primer partido (base 0, K/instancia/goles/localía idénticos a la serie individual). Salida embebida: `public/historico/base_datos/index.json` (estado/checkpoints/huecos), `{anio}.json` solo de años con partidos (partidos con ΔELO bilateral, `oficial` y W aplicado + ELO al cierre) y `selecciones_global.json` (serie por selección, formato `selecciones_elo/{id}.json`).

- **1872 — primer oficial, reglas FA:** Escocia 0–0 Inglaterra (30/11/1872, Hamilton Crescent, Glasgow) se jugó bajo las reglas de la **Football Association (1863), no Sheffield** —eran otro código, para otros partidos—: **sin penalización alguna por "reglas Sheffield"**. K20 (TM lo lista como amistoso), sede real con localía +100 para Escocia, sin penales/prórroga: `dr = 0−0+100`, W=0.5/0.5 → ΔELO **−2,8/+2,8** (Escocia cierra 1872 en −3, Inglaterra en +3).
- **No oficiales (anteriores al 30/11/1872):** si TM los publica (en el `spielplan` actual **no hay partidos en 1870–1871**: páginas vacías verificadas el 2026-12-15), se marcan `oficial:false` y usan **W atenuado hacia el empate: ganador 0.75, perdedor 0.25, empate 0.5/0.5** (así mueven muy poco el ELO; invertir ganador/perdedor premiaría al perdedor con ΔELO positivo). Los oficiales mantienen W según marcador publicado (1/0.5/0).
- **Hueco 1873–1887:** años con partidos en TM (ej. Inglaterra 4–2 Escocia, 08/03/1873) pero **aún no cargados**: el ELO 1888+ vigente se recomputará desde 1872 cuando se procesen (`index.json` → `aniosSinProcesar`).
- Resultado vigente: 19 partidos (1872 + 1888–1890) de Inglaterra, Escocia, Gales e Irlanda, todos «Partidos amistosos» K20 sin instancia; cierres 1890 — Inglaterra **105**, Escocia **67**, Gales **−23**, Irlanda **−149** (suma 0 entre las cuatro; Inglaterra/Escocia se movieron +2/−2 al anteponer el empate de 1872).
- **Alineaciones reales:** con `--alineaciones`, el pipeline baja la página de formación de TM (`/x/aufstellung/spielbericht/{matchId}`, el `matchId` sale del enlace del `spielplan`) y guarda titulares/suplentes con posición cruda de TM, dorsal, capitán y foto por partido (`alineaciones` en `{anio}.json`, checkpoint `cp.detalles`). Los 19 partidos cargados traen formación completa (1872: los 11+11 reales, Gardner/Barker incluidos; jugadores distintos por año: 1872: 22, 1888: 92, 1889: 103, 1890: 101), que alimenta el modal de partido y la pestaña Jugadores de ese año.

**Escudos históricos por época** (`escudoHistorico(seleccionId, anio)` en `elo.service.ts`, usado en lista de partidos y modal; fallback al escudo actual si no hay mapeo):

| Selección | Años | Escudo |
|---|---|---|
| Escocia (3380) | 1872–1881 | León rampante **blanco** sobre oro (bordado en 1872; el rojo se documenta desde 1875 y domina en los 80) |
| Inglaterra (3299) | 1872–1948 | **Tres leones azules sobre plata con corona**, sin rosas Tudor (llegaron en 1949) |

Commons no publica archivos de escudo 1872 sueltos: los assets locales son recreaciones recoloreadas desde heráldica medieval de Wikimedia Commons al blasón de época, con la procedencia escrita en el propio SVG:

| Archivo local | Deriva de (Wikimedia Commons) | Recoloreo |
|---|---|---|
| `public/historico/escudos/escudo-escocia-1872-1881.svg` | «Royal Arms of the Kingdom of Scotland.svg» | León rojo → **blanco** sobre el campo dorado heráldico |
| `public/historico/escudos/escudo-inglaterra-1872-1948.svg` | «Royal arms of England.svg» | Campo rojo → **plata**, leones dorados → **azules** (lenguas rojas), corona agregada sobre el escudo; sin rosas Tudor |

**No sale ningún escudo histórico de una URL de Transfermarkt**: los `wappen` de TM son los diseños actuales y solo se usan como fallback fuera de rango (`escudoDe`/`escudoPorPartido`: primero `escudoHistorico`, después el escudo actual del ranking). En 1872 el modal muestra siempre el asset local.

Mientras el global no cubra la historia completa de ARG/URU/BRA, esas tres conservan su serie individual (precedencia documentada en `elo.service.ts`); el resto del ranking muestra el ELO global al cierre del último año procesado. Al agregar un año hay que importar su JSON en `BASE_DATOS_ANIOS_EMBEDDED` (`src/services/elo.service.ts`).

### 5.3 Regla general para clubes (Liga Argentina)

Mismo criterio que el global de selecciones: **orden cronológico global de todos los partidos de los clubes**, desde el **primer partido de cada club** hacia adelante, con ELO multilateral (rival real). Para la liga completa primero se hace una **oleada de validación** (1 club, 1 década) antes de arrancar la temporada completa.

---

## 6. Clubes (Liga Argentina) — estado y plan

- Los equipos de liga y jugadores se documentan aparte y siguen su propio roadmap; el criterio de cálculo es el del §5.3 (global cronológico multilateral).
- Plan: validación con 1 club y 1 década antes de la liga completa.

---

## 7. Limitaciones conocidas

1. **Rival = 0** (serie individual): no permite comparar selecciones; se corrige con el global (§5.2).
2. **Penales**: victoria plena en vez de reparto 0,75/0,25.
3. **Sede neutral**: TM marca H/A nominal y se aplica ±100 completo.
4. **Prórroga**: el marcador con alargue vale igual que uno de 90'.
5. **Inactividad**: sin decaimiento por años sin jugar.

---

## 8. Reproducibilidad

```bash
# Corrida completa (o reanudación desde checkpoint) — ~10 min con delays de 3–5 s
node scripts/historico/generate_seleccion_argentina.cjs --from 1901 --to 2025

# Recalcular la serie desde el checkpoint SIN re-scrapear (aplica los
# multiplicadores de instancia actuales; útil tras cambiar reglas/ELO)
node scripts/historico/generate_seleccion_argentina.cjs --recalcular --from 1901 --to 2025
node scripts/historico/generate_seleccion_argentina.cjs --id 3449 --slug uruguay --nombre Uruguay --recalcular --from 1901 --to 2025
```

- Checkpoints por temporada en `scripts/historico/checkpoint/seleccion_{id}.json` (gitignoreado): si TM bloquea (403/429/captcha) el script guarda y se detiene; reejecutar reanuda.
- Misma receta para otra selección: cambiar `SELECCION_ID`/slug y el archivo de salida `public/historico/selecciones_elo/{id}.json`.
- El global multilateral (§5.2) se consumirá de estos mismos JSONs (partidos por selección) y recalculará la serie conjunta; los archivos individuales no se borran.

```bash
# Inicios: 1870-1872 solo con Inglaterra/Escocia (TM no publica 1870-71)
node scripts/historico/generate_base_datos_global.cjs --from 1870 --to 1872 --seed-ids 3299,3380

# Base de Datos global (scrapea las temporadas que falten y recalcula el
# multilateral completo desde el primer partido)
node scripts/historico/generate_base_datos_global.cjs --from 1888 --to 1890

# Solo recalcular SIN re-scrapear la cadena completa 1872→último año
# (tras cambiar reglas/K/instancia o sumar un año al checkpoint)
node scripts/historico/generate_base_datos_global.cjs --from 1870 --to 1890 --recalcular
npm run db:global -- --from 1870 --to 1890 --recalcular
```

- Checkpoints por temporada+selección en `scripts/historico/checkpoint/base_datos_global.json` (gitignoreado); ante bloqueo guarda y se detiene (exit 2), reejecutar reanuda sin re-scrapear lo hecho.
- La salida alimenta primero la pestaña Base de Datos; el ranking de Selecciones consume `selecciones_global.json` con la precedencia del §5.2 (individual ARG/URU/BRA hasta que el global las cubra).