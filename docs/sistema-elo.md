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
- Resultado vigente: 19 partidos (1872 + 1888–1890) de Inglaterra, Escocia, Gales e Irlanda, todos K20 sin instancia; cierres 1890 — Inglaterra **105**, Escocia **67**, Gales **−23**, Irlanda **−149** (suma 0 entre las cuatro; Inglaterra/Escocia se movieron +2/−2 al anteponer el empate de 1872). Los cruces británicos 1888–1890 (el Home Championship) se rotulan `British Home Championship` conservando K20 (§10); el de 1872 sigue como amistoso.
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
5. **Inactividad (equipos/selecciones)**: sin decaimiento por años sin jugar. Para **jugadores** sí hay decaimiento por edad/inactividad y Peak ELO (§9).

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

---

## 9. Peak ELO de jugador + ELO dinámico con curva de edad/inactividad — ✅ implementado (detalle del jugador)

Cálculo en **código** (módulo puro `src/services/eloJugadorCurva.ts` + builder `getCurvaEloJugador` en `src/services/elo.service.ts`), no en Excel. Se calcula al abrir el detalle desde los JSON embebidos; no se persiste en tabla nueva porque es determinista y recomputable desde esas mismas fuentes.

### Decisiones cerradas

1. **¿Sigue jugando a los 50 o está retirado?** Ambas cosas, según el dato: mientras el jugador tenga partidos se le aplica la curva de edad (también a los 50+); si acumula **2 años sin partidos dentro de la ventana observada**, se lo declara retirado **de esa serie** y el ELO dinámico se **congela** en el cierre del último año activo (ya no decae). El Peak ELO se conserva siempre.
2. **Escala:** la única del sistema, base **0** con clamp **[-5000, +5000]** (misma escala que selecciones y equipos). No hay escala 1000–2000 ni piso 1000: el decaimiento es **hacia la media 0** (`elo *= 1 − tasa`), así que un ELO positivo baja hacia 0 (y uno negativo sube hacia 0) sin piso duro.
3. **¿Jugadores o también equipos?** La curva de edad es **solo para jugadores**: los equipos/selecciones no envejecen y su cálculo (§1/§5) no se toca. La inactividad de equipos sigue sin decaimiento (§7).

### Fórmula (al cierre de cada año, una aplicación por año)

```
deltaBase(Anio) = eloBase(Anio) − eloBase(Anio−1)     # 0 si no jugó ese año
eloPre          = eloDinamico(Anio−1) + deltaBase(Anio)
tasa            = max(tasaPorEdad(edad), inactivo ? 10 % : 0)
eloDinamico     = clamp(eloPre × (1 − tasa), −5000, +5000)
eloPico         = max(eloDinamico) histórico, con año y edad del pico
```

| Edad al cierre del año | Tasa anual |
|---|---|
| ≤ 31 | **0 %** |
| 32–35 | **1,5 %** |
| 36–39 | **3 %** |
| ≥ 40 | **8 %** |

- **Inactividad:** año sin partidos oficiales dentro de la ventana (y antes del retiro) = **10 %**, tomando el **máximo** con la tasa por edad, nunca la suma (sin doble penalización).
- **Retiro/congelamiento:** ≥2 años sin jugar hasta el cierre de la ventana observada → congelado en el último año activo; en la gráfica los años siguientes van planos.
- **Peak ELO:** máximo de la serie dinámica; nunca baja. Mientras el jugador no esté retirado se muestra como «aún en progreso» (puede seguir subiendo).
- **Datos insuficientes:** menos de 2 años con partidos (o jugador fuera de las muestras cargadas) → no hay pico ni curva; la UI muestra «Sin datos suficientes».

### Serie base anual de hoy (alcance y limitaciones honestas)

- **No existe todavía un ELO individual v2.0** de rendimiento por partido para jugadores (el v2.0 con K×instancia/W/goles/localía suma-cero es el de selecciones/equipos, §1/§5). La serie base actual de un jugador de selección es la definición ya usada en la app (**ELO del equipo + bonus**), anualizada: `eloBase(Anio) = ELO de su selección al cierre del año (elo_por_anio 3437/3449) + bonus por tarjetas del jugador ese año (BONUS_EVENTOS, tope anual [−30, +15]`; los goles hoy no suman bonus. Solo se construye para jugadores de las alineaciones propias ARG/URU cargadas (muestra 2021/22–2025); fuera de eso, «Sin datos suficientes».
- **Fecha de nacimiento:** las fichas embebidas de selección no la traen. Sin año de nacimiento no hay tasa por edad ni edad del pico (pico, inactividad y retiro sí se calculan). La edad solo entra cuando la apertura trae edad actual (ranking en vivo de clubes): `anioNacimiento ≈ añoActual − edad` (±1). Cuando el pipeline de jugadores (o el plugin nativo) exponga la fecha de nacimiento, la curva de edad se activa sin cambiar la fórmula.
- La ventana es la **muestra cargada**, no la carrera completa: un jugador sin partidos en esa muestra puede seguir jugando en su club; el «retirado» del §9 es respecto de esa serie de selección.

### UI (detalle del jugador)

- Dos valores: **ELO Pico** (dorado, con año y edad del pico) y **ELO Actual** (dinámico; si está retirado: «Retirado — ELO congelado al cierre de [año]»). El badge de cabecera pasa a mostrar el ELO Actual cuando hay curva, y el valor de la tarjeta si no.
- Gráfica anual de la serie dinámica con el pico marcado (punto dorado), para ver subida → pico → caída/estabilización.

---

## 10. Torneos oficiales 1870–1890: clubes en la Base de Datos — ✅ cargado 1888–1890

Verificado contra Transfermarkt (páginas `gesamtspielplan`, 2026-12-15). Nada amateur y ninguna segunda división anterior a 1892:

| Torneo | En TM | Cargado |
|---|---|---|
| **British Home Championship** (1884+) | No es competición de TM: sus partidos están en los `spielplan` como amistosos | Ya cargado 1888–1890 (§5.2); ahora **rotulado** `British Home Championship` conservando **K20** (los ratings de selecciones no cambian; verificado por diff) |
| **FA Cup** (`FAC`) | Sí, `gesamtspielplan/pokalwettbewerb/FAC` (1889/90: 36 partidos; 1887/88 incluye qualifying rounds: 144) | ✅ Saisons 1887–1889 |
| **First Division (- 91/92)** (`EFD1`, la Football League) | Sí, desde 1888/89 (12 clubes, 132 partidos/temporada) | ✅ Saisons 1888–1889 |
| **SFA Cup** (`SFA`) | Sí, `gesamtspielplan/pokalwettbewerb/SFA` (1888/89: 126 jugados + 13 `−:−` sin jugar) | ✅ Saisons 1887–1889 |
| **Football Alliance** (1889–92) | **No existe en TM** como competición (el `spielplan` 1889/90 de The Wednesday solo lista FA Cup) | ❌ No cargable desde TM; no se inventa |

### Cómo corre (`--clubes` en `generate_base_datos_global.cjs`)

- Fuente: una página `gesamtspielplan` por competición-temporada (`parseGesamtspielplan`: fecha que se hereda dentro del grupo, ronda por encabezado, equipos/ids por enlaces `verein`, `matchId` de `spielbericht`). Filas `−:−` se descartan contando en checkpoint.
- **Pool ELO separado**: multilateral suma cero propio de clubes (base 0, clamp ±5000, **K30** bucket «otros torneos» × instancia de copa × factor de goles, localía +100). Clubes y selecciones nunca juegan entre sí, así que no hay cruce de ratings ni se pisan los valores vigentes de selecciones.
- Temporadas `saison_id ∈ [from−1, to−1]` (una temporada cruza el cambio de año: el año calendario `to` queda completo con la saison `to−1`). Sin `--clubes` no se scrapea, pero lo que ya está en el checkpoint (`cp.torneosClubes`) se sigue calculando y emitiendo.
- **Corrección de fechas**: si TM publica un partido fuera de la ventana `[saison, saison+1]` (ej. FA Cup 1889/90, 3ª ronda el 15/02/**1880**), el año se recalcula (mes ≥9 → saison; resto → saison+1) y queda en `index.json → correcciones`.
- Salida: los mismos `{anio}.json` con `partidos[].clase:'club'|'seleccion'` y lista `clubes` (ELO al cierre por club), más `clubes_global.json` (338 clubes en el pool 1887–1890; Preston NE arriba con 338 al cierre de 1890). `selecciones_global.json` no cambia.
- **Alineaciones de clubes: todavía no scrapeadas** (`alineaciones: null`): el modal muestra «Sin datos de jugadores para este partido». Con `--alineaciones` el pipeline las baja por `matchId` (ya guardado en cada partido), reanudable desde checkpoint.

### UI (Base de Datos)

- Partidos **agrupados por torneo** (encabezado dorado con conteo), dentro de cada grupo en orden cronológico.
- Tarjeta nueva **«ELO de clubes al cierre de [año]»** con escudo, V-E-D/PJ/GF/GC y ELO, separada de la de selecciones.
- Al tocar un partido sin alineación, el detalle compartido muestra «Sin datos de jugadores para este partido» sin romperse.