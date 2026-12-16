# 📘 Sistema ELO — Elo Futbol

**Versión de referencia:** 1.2.20 (selecciones con historia calculada; instancia aplicada)
**Estado:** ELO de selecciones nacionales corriendo en producción para **Argentina (1902–2025, ELO 314)** y **Uruguay (1902–2025, ELO 101)**. Ambos se calculan hoy en **serie individual con rival = 0** (simplificación documentada en §5). El **global multilateral (§5.2) cubre la carga masiva 1871–1899 completa** (selecciones + clubes, sin huecos): 127 partidos internacionales de 6 selecciones y 7861 de clubes en 8 competiciones (§10). Alimenta la pestaña **Base de Datos** y el ranking de Inglaterra/Escocia/Gales/Irlanda/EE. UU./Canadá con su ELO al cierre de 1899, sin pisar las series individuales. El sistema de clubes/liga sigue su propio camino (§6).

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
- **Carga masiva 1871–1899 (2026-12-16):** sin huecos (`index.json` → `desde:1871, hasta:1899, aniosSinProcesar:[]`). Universo de selecciones pre-1900 cerrado por scrapping con cierre de rivales: Inglaterra, Escocia, Gales (debut 1876), Irlanda (1882) desde TM + Estados Unidos/Canadá (debut 1885, vía RSSSF: TM recién los registra desde 1916/1924; `oficial:false` según RSSSF). Ninguna otra selección jugó un internacional antes de 1900.
- Resultado vigente: **127 partidos** (125 TM + 2 RSSSF), todos K20; cierres 1899 — Inglaterra **241** (67 PJ), Escocia **176** (68), Canadá **5** (2), Estados Unidos **−5** (2), Gales **−198** (63), Irlanda **−219** (52); suma 0. Los cruces británicos desde 1884 se rotulan `British Home Championship` (16 ediciones × 6) conservando K20 (§10); los anteriores siguen como amistosos.
- **Alineaciones reales:** con `--alineaciones`, el pipeline baja la página de formación de TM (`/x/aufstellung/spielbericht/{matchId}`) y guarda titulares/suplentes con posición cruda de TM, dorsal, capitán y foto por partido, **más** `info` del encabezado (estadio, árbitro, asistencia, resultado al entretiempo) en el mismo checkpoint `cp.detalles`. **125/127 internacionales traen formación completa** (1872: los 11+11 reales, Gardner/Barker incluidos; TM publica 11v11 desde 1873), que alimenta el modal de partido y la pestaña Jugadores de ese año. Solo faltan los dos USA–Canadá 1885/86 (sin `matchId` TM; van `sin_datos: true` con estadio/asistencia/árbitro de RSSSF).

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

## 10. Torneos oficiales 1871–1899: clubes en la Base de Datos — ✅ carga masiva 1871–1899 (2026-12-16)

Verificado contra Transfermarkt (páginas `gesamtspielplan`) y, donde TM no llega, RSSSF/todor66 (fuentes citadas por partido en `fuente`). Nada amateur y ninguna segunda división anterior a 1892:

| Torneo | En TM | Cargado 1871–1899 |
|---|---|---|
| **British Home Championship** (1883/84+) | No es competición de TM: sus partidos están en los `spielplan` como amistosos | ✅ 16 ediciones × 6 partidos = 96, **rotulado** conservando **K20** (§5.2) |
| **FA Cup** (`FAC` + `FACR`) | Sí desde 1871/72; incompleta desde 1897/98 (solo tramo final) | ✅ 28 ediciones, 1538 partidos (TM 1477 + RSSSF `engcup` 61 desde 1ª ronda 1897–99) |
| **SFA Cup** (`SFA` + `SCUP`) | Sí 1873/74–1890/91; vacío desde 1891/92 | ✅ 26 ediciones, 2371 partidos (TM 2099 + RSSSF `scotcuphistfull` 272 desde 1ª ronda 1891–99; preliminares 1891–99 sin registro, ver cobertura) |
| **Welsh Cup** (`WALC`) | **Sin datos pre-1900 en TM** (`WALE` vacío verificado: la página cae a la temporada actual) | ✅ RSSSF `wal{AAAA}`: 432 partidos con fecha exacta 1877–1897; 1897–99 sin fechas en la fuente (SIN REGISTRO, ver `index.json`) |
| **Irish Cup** (`NIRC`) | **Sin datos pre-1900 en TM** | ❌ SIN REGISTRO completo: RSSSF solo trae semifinales/finales (sin fechas) y Wikipedia ediciones parciales; no se inventan fechas |
| **First Division (- 91/92)** (`EFD1` + `FL1X`, Football League) | Sí desde 1888/89; vacío 1895/96–1897/98 y parcial 1894/95 | ✅ 11 temporadas, 2321 partidos (TM 1560 + todor66 761; 1894/95 fusionada con dedupe) |
| **Scottish Football League** (`SC1`) | Sí desde 1890/91 (91 partidos la primera: 90 + playoff) | ✅ 9 temporadas, 853 partidos |
| **Football Alliance** (`FALL`, 1889–92) | **No existe en TM** como competición | ✅ todor66 + matriz Wikipedia: 346 partidos (1889/90: 130/131 — falta Walsall–Bootle sin fecha en la fuente; 1890/91: 125/132; 1891/92: 91/132 — todor66 incompleto, faltantes en `coberturaParcial`) |

- **Fuentes externas (`--extras`, checkpoint `cp.extras`)**: todor66 (Football Alliance/Division I; fechas) fusionado con la matriz de marcadores de Wikipedia (dirime duplicados/anulados; `discrepanciaFuentes` por partido cuando se corrige) y RSSSF (`wal{AAAA}`, `engcup{AAAA}`, `scotcuphistfull`). Los extras se deduplican contra TM por par ordenado + fecha (±7 días; TM manda y el partido TM queda `discrepanciaFuentes: true` si difieren marcador/fecha).
- **Canonicalización de clubes (auditoría TM+RSSSF/todor66, 2026-12-16)**: un club = un id canónico (`tm_id` de Transfermarkt). TM trae ids duplicados para el mismo club (22 grupos por nombre normalizado, ej. Rangers FC con 3 ids): se fusionan en el primario de más PJ, los demás quedan como `aliasNombres`. Todo partido de fuente externa resuelve su club contra el catálogo TM (`construirMapaCanonicoClubes`: alias explícitos → nombre/clave normalizados → subset de tokens con ambos lados ≥2 tokens). Sin resolución: **`pendiente_mapeo: true`, `tmId: null`** — jamás se inventa un tm_id; el club conserva un `idInterno` negativo estable solo como identidad de registro, **fuera del multilateral y del ranking** (sus 452 partidos quedan en el JSON histórico con `sinElo: true`, ELOs en `null`). Estado final: **702 clubes canónicos con ELO** (suma ≈ 0), **108 pendiente_mapeo** (junior escoceses/galeses y difuntos de la Alliance sin entrada TM), detalle en `public/historico/base_datos/clubes_map.json` e `index.json → clubesMap`. Las selecciones no se tocan: todas tienen tm_id real (Inglaterra 3299, Escocia 3380, Gales 3864, Irlanda 3509, EE. UU. 3505, Canadá 3510).
- **SIN REGISTRO documentado** (`index.json → sinRegistro`): cualquier saison TM con 0 partidos (WALE/NIRC pre-1900), Irish Cup completa, Southern/Northern/Midland League y segundas divisiones GB2/SC2 pre-1900 (TM sin partidos verificado).

### Verificación mundial 1871–1899 en TM (2026-12-16) — sin datos continentales

La base es mundial: se verificó en Transfermarkt todo lo que existía fuera del Reino Unido en el rango. **TM no tiene partidos pre-1900 en ninguna** (cada saison intentada quedó en el checkpoint y en `sinRegistro`; sanity del parser OK en temporadas modernas):

| Competición (código TM) | Fundación | Probado | Resultado en TM |
|---|---|---|---|
| Eredivisie (NL1) | 1888 | 1888/89–1898/99 | 0 partidos (cae a temporada actual; datos desde 1956) |
| KNVB Beker (NLP) | 1898 | 1898/99 | 0 (datos desde los 70) |
| First Division Bélgica (BE1) | 1895 | 1895/96–1898/99 | 0 (páginas vacías; datos desde el s. XX) |
| Swiss Super League (C1) | 1897 | 1897/98–1898/99 | 0 (dropdown TM termina en 1933/34) |
| Serie A Italia (IT1) | 1898 | 1898 y 1899 | 0 (cae a actual) |
| Primera División Argentina (ARG1) | 1891 | 1891–1899 | 0 por `saison_id` (también 1967/1980: el endpoint no sirve históricas) |
| Irish League (NIR1) | 1890 | 1890/91–1898/99 | 0 (cae a actual) |
| Regionales alemanas (Berlín/Hamburgo) | 1890s | búsqueda TM | Sin wettbewerb (RSSSF solo tablas sin fechas) |
| Mistrovství Čech (Bohemia) | 1896 | búsqueda TM | Sin competición TM (Charity Cup desde 1906) |
| Selecciones continentales | — | spielplan 1899 (FRA/BEL/NED/DEN/GER/SUI/ITA/ESP/ARG/URU) | 0 partidos (debuts reales 1902–1920) |

Las definiciones con `fundacion` quedaron en Continentes/Mundo (`Continentes.tsx`/`Mundo.tsx` filtran por `fundacion <= año`), igual que la Irish Cup: se ven desde su año de fundación, sin datos cargados.

### Ampliación mundial desde RSSSF (2026-12-16, `--extras` ARGX/NEDX/SUIX/ITAX)

| País/Competición | Ediciones cargadas | Partidos | Fuente | Estado |
|---|---|---|---|---|
| Argentina — Primera División (`ARGX`) | 1891, 1893–1899 (1892 sin campeonato) | 185 | RSSSF `arg{AAAA}.html` (fecha exacta; walkovers sin marcador excluidos) | Parcial: 1891 sin 1 partido con fecha en la fuente; resto completo según tabla |
| Países Bajos — Eerste Klasse (`NEDX`) | 1888/89–1898/99 (11) | 333 | RSSSF `ned{AAAA}.html` + whitelist de tablas `nedamahistwest/oost` | Parcial: solo partidos con fecha en bracket de la ficha (excluidos reservas/Tweede/otras secciones) |
| Suiza — Serie A (`SUIX`) | 1897/98, 1898/99 | 17 | RSSSF `zwit{AAAA}.html` | Parcial: solo el primer partido tras cada bracket tiene fecha (el resto sin fecha exacta, excluidos) |
| Italia — Campeonato (`ITAX`) | 1898, 1899 | 6 | Wikipedia/Lega Serie A (manual, citado por partido) | Completo (3+3 partidos del formato cuadrangular/final de la época; final 1898 con `pró.`) |
| Bélgica — First Division (`BE1`) | 1895–1899 | 0 | RSSSF `belghist` (solo tablas), Wikipedia (matriz sin fechas), BSDB (ruta vieja 404) | **SIN REGISTRO** de fechas por partido |
| Alemania regional / Bohemia | 1891–1899 | 0 | RSSSF tablas/finales sin fechas | **SIN REGISTRO** de fechas por partido |
| Norteamérica / Asia / Oceanía / África | — | 0 | RSSSF/Wikipedia (EE. UU./Canadá 1885–86 ya cargados vía RSSSF en §5.2; Sudáfrica 1887 solo rondas sin fechas) | **SIN REGISTRO** (sin ligas estructuradas pre-1900) |

- **Canonicalización mundial**: el catálogo TM se amplía por búsqueda (`ampliarCatalogoTM`, solo nombre normalizado exacto contra el término canónico; nunca por similitud). Resueltos y verificados por título TM: Koninklijke HFC Haarlem (28378), HVV Den Haag (2898), FC Zürich (260), FC Yverdon (68520), Buenos Aires FC (125296). Homónimos TM prohibidos vía `DENYLIST_TM` (Caledonian FC escocés 32745, London Caledonians 119250, Caledonian 136791 —la clave de 1 token ya no resuelve sin alias—, Belgrano de Córdoba 136156, 'High School' UK 136903, Victoria de Helensburgh 136940): la clave de resolución solo vale con alias explícito verificado o ≥2 tokens distintivos, y el subset exige ambos lados ≥2 tokens con diferencia ≤1. El resto (casi todo ARG/NED/SUI/ITA de la época) quedó **`pendiente_mapeo`** fuera del ELO y del ranking: 171 clubes, 977 partidos `sinElo` en el JSON histórico.

### Cómo corre (`--clubes` en `generate_base_datos_global.cjs`)

- Fuente: una página `gesamtspielplan` por competición-temporada (`parseGesamtspielplan`: fecha que se hereda dentro del grupo, ronda por encabezado, equipos/ids por enlaces `verein`, `matchId` de `spielbericht`). Filas `−:−` se descartan contando en checkpoint.
- **Pool ELO separado**: multilateral suma cero propio de clubes (base 0, clamp ±5000, **K30** bucket «otros torneos» × instancia de copa × factor de goles, localía +100). Clubes y selecciones nunca juegan entre sí, así que no hay cruce de ratings ni se pisan los valores vigentes de selecciones.
- Temporadas `saison_id ∈ [from−1, to−1]` (una temporada cruza el cambio de año: el año calendario `to` queda completo con la saison `to−1`). Sin `--clubes` no se scrapea, pero lo que ya está en el checkpoint (`cp.torneosClubes`) se sigue calculando y emitiendo.
- **Corrección de fechas**: si TM publica un partido fuera de la ventana `[saison, saison+1]` (ej. FA Cup 1889/90, 3ª ronda el 15/02/**1880**), el año se recalcula (mes ≥9 → saison; resto → saison+1) y queda en `index.json → correcciones`.
- Salida: los mismos `{anio}.json` con `partidos[].clase:'club'|'seleccion'` y lista `clubes` (ELO al cierre por club canónico), más `clubes_global.json` (704 clubes canónicos en el pool 1871–1899 —incluidos HVV Den Haag y Koninklijke HFC Haarlem resueltos a TM—; Rangers FC —ids TM fusionados— arriba con 755 al cierre de 1899; sección `pendientesMapeo` separada, fuera del ranking). `selecciones_global.json` no cambia de formato ni de valores.
- **Campos por partido (carga 1871–1899)**: `matchIdGlobal` único `GLOBAL-AAAA-COMP-XXXX`, `codigoCompeticion`, `edicion` (`1871-72`, `1883-84`…), `estadio`/`ciudad`/`arbitro`/`asistencia`/`resultadoEntretiempo` cuando la fuente los publica, `fuente` verificable y `discrepanciaFuentes`. Sin alineación: `alineaciones: []` + `sin_datos: true` (nunca inventada).
- **Alineaciones de clubes: no scrapeadas en esta pasada** (`sin_datos`): el modal muestra «Sin datos de jugadores para este partido». Las de **selecciones sí** están cargadas (125/127 internacionales con formación; solo faltan los dos USA–Canadá RSSSF sin `matchId` TM). Con `--alineaciones --detalles-clubes` el pipeline baja también las de clubes por `matchId`, reanudable desde checkpoint.
- **ELO v2.0 (global)**: factor de goles **con tope** `gd≤4` (máx ×2.0); penales W 0.75/0.25 y prórroga W 0.85/0.15 cuando la fuente lo marca en el detalle (pre-1900: 4 con `pen.`, 51 con `pró.`). La serie individual ARG/URU conserva su fórmula sin tope (docs §1).

### UI (Base de Datos)

- Partidos **agrupados por torneo** (encabezado dorado con conteo), dentro de cada grupo en orden cronológico.
- Tarjeta nueva **«ELO de clubes al cierre de [año]»** con escudo, V-E-D/PJ/GF/GC y ELO, separada de la de selecciones.
- Al tocar un partido sin alineación, el detalle compartido muestra «Sin datos de jugadores para este partido» sin romperse.

---

## 11. Pantallas Continentes y Competiciones + peso por torneo — ✅ implementado (sin recalcular ELOs)

Bottom nav de 7 ítems en orden exacto: **Continentes | Competiciones | Selecciones | Equipos | Jugadores | B. Datos | Config** (etiquetas cortas donde hace falta + tipografía adaptativa `clamp()`; pestaña activa resaltada en `App.tsx`/`App.css`). Rutas `/continentes`, `/competiciones` (la vieja `/ligas` redirige) y rutas propias `/selecciones|/equipos|/jugadores` para Home (compartir `/` entre tabs rompía la navegación de Ionic al volver desde otra pestaña). **Pantalla inicial: Continentes** — `/` redirige a `/continentes` y la pestaña activa al abrir es Continentes.

**Jerarquía de navegación**: Continente → Competiciones del continente → participantes (selecciones o equipos) → jugadores. El detalle de un continente ya no lista selecciones/ligas sueltas: muestra solo sus competiciones continentales. Como todavía no hay historial por edición cargado, los participantes de una competición de selecciones son las selecciones de la confederación ordenadas por ELO (la UI lo aclara), y los de una de clubes se muestran como «Sin equipos cargados todavía».

### ELO de continente (`getContinentes` en `elo.service.ts`)

- Universo: UEFA, CONMEBOL, CONCACAF, CAF, AFC, OFC (en ese orden; cualquier confederación futura que aparezca en el ranking se agrega al final).
- **Criterio de orden (estable, no por ELO)**: orden fijo por confederación salvo que se decida lo contrario — el ELO de continente depende de la cobertura cargada y reordenaría la lista a medida que se carguen años. Dentro de cada continente, selecciones ordenadas por ELO desc (desempate por nombre) y ligas con datos por ELO desc (las sin datos, al final por nombre).
- Fórmula: **promedio ponderado por PJ** de los ELO de sus selecciones ya cargadas (si ninguna tiene PJ, media simple), base 0, **clamp ±5000**, redondeo entero.
- **Ejemplo (por qué CONMEBOL 174 y UEFA 17, con la carga 1871–1899)**: solo pesan las selecciones con PJ cargados; las demás aportan peso 0 (no una media simple que las diluya a 0). CONMEBOL: (314·989 + 104·1063 + 101·896) / 2948 = 511594/2948 ≈ **174**. UEFA: (241·67 + 176·68 − 198·63 − 219·52) / 250 = 4251/250 ≈ **17** (la media simple de esas cuatro daría −28). La diferencia es cobertura, no fuerza: CONMEBOL pondera ~2948 PJ de series individuales completas; UEFA, los 250 PJ del multilateral 1871–1899, con Irlanda (−219) y Gales (−198) tirando hacia abajo. A medida que el global cargue más años/selecciones, ambos valores se estabilizan. La UI lo aclara en una línea sin tecnicismos.
- **Emblemas y logos (solo URLs verificadas visualmente, 2026-12-15)**: escudos de las 6 confederaciones desde Wikimedia (UEFA/CONMEBOL desde en.wikipedia, CONCACAF/CAF/AFC/OFC desde Commons) y logos de torneos desde el CDN de Transfermarkt (`logo/homepageWappen150x150/{código}.png`: Eurocopa, Champions, Nations League) y Wikimedia (Europa League, Libertadores, Copa Oro). Todo lo demás queda `logo: null` → fallback a ícono de trofeo. Se muestran **transparentes, integrados al tema oscuro, sin caja**: los logos oficiales de una sola tinta oscura (CAF, AFC, CONCACAF, OFC, Nations League, Libertadores) llevan flag `monocromo` y se renderizan en blanco puro con `brightness(0) invert(1)` en vez de un recuadro blanco.
- Detalle por continente: solo sus **competiciones continentales** (cada una con tipo `selecciones|clubes` en `TorneoContinental`); al tocar una, se abre su ranking de participantes (selecciones de la confederación por ELO desc, o «Sin equipos cargados todavía»). Sin selecciones (OFC en el top 50): «Sin selecciones cargadas todavía».

### Pantalla Competiciones (ex Ligas)

Agrupada por tipo: **Intercontinentales/Mundiales** (Copa del Mundo, Mundial de Clubes, Copa Intercontinental — `COMPETICIONES_INTERCONTINENTALES`, sin datos por ahora), **Continentales** (las de cada confederación, con logo/fallback y detalle a participantes igual que desde Continentes) y **Nacionales** (las ligas de `getLigas` de abajo: con datos primero por ELO desc, placeholders después). El detalle de una nacional conserva equipos + peso por torneo.

### ELO de liga (`getLigas` en `elo.service.ts`)

- Fórmula: **promedio ponderado por partidos jugados en ese torneo** de los ELO globales de sus clubes (pool de clubes §10), base 0, **clamp ±5000**, redondeo entero. Lista ordenada por ELO desc; detalle con equipos (escudo, V-E-D/PJ/GF/GC **solo en ese torneo**, ELO del club).
- Datos iniciales (1871–1899): **FA Cup**, **Football League First Division**, **Football Alliance**, **SFA Cup**, **Scottish Football League** y **Welsh Cup**, todas UEFA. Ligas modernas (Premier League, La Liga, Serie A, Bundesliga, Ligue 1, Liga Profesional Argentina, Brasileirão Série A) como placeholders `elo: null` con «Sin datos cargados todavía», hasta que se carguen sus partidos con el pipeline (§10).

### Peso por torneo (estructura; NO aplicado todavía)

Tipos `CategoriaPesoTorneo`/`PesoTorneoInfo`, mapa `PESO_POR_CATEGORIA` y clasificador `pesoTorneo(nombre)` en `elo.service.ts`. Cuando se recalculen ELOs en un paso siguiente, multiplicará el K del partido (`K_efectivo = K × instancia × peso`, antes del factor de goles):

| Categoría | Ejemplos | K base | Peso |
|---|---|---|---|
| Champions | Champions League, Copa Libertadores | 60 | **1,5×** |
| Continental secundaria | Europa League, Copa Sudamericana, Conference League | 50 | **1,3×** |
| Liga local | Premier League, First Division, La Liga, Serie A… | 40 | **1,0×** |
| Copa nacional | FA Cup, SFA Cup, copas nacionales | 30 | **0,9×** |
| Supercopa | Supercopa, Recopa | 20 | **0,8×** |
| Otra | resto | 30 | 1,0× |

⚠️ **No recalcular todavía**: ningún ELO cargado cambia por esta estructura. En particular, el pool histórico de clubes (§10) sigue con su K30 cargado aunque «liga local» ya tenga K base 40 para el futuro recálculo; la pantalla Competiciones muestra el peso solo como información.