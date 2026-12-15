---

# 📘 Documentación — Sistema ELO de Elo Futbol

> **Nota (1.2.14):** el sistema ELO de **selecciones nacionales** (fórmula vigente, K por torneo, partidos con ΔELO e instancia) está documentado en [`sistema-elo.md`](sistema-elo.md). Este documento cubre equipos de liga y jugadores, en estado anterior a esa formalización.

**Versión de referencia:** 1.1.0
**Estado:** Motor ELO de equipos funcionando con SQLite. ELO de jugadores en etapa inicial (solo eventos). Sin fusión todavía.

---

## 🧭 1. Visión general

Elo Futbol tiene **dos rankings separados** que todavía no se mezclan:

| Ranking | Qué mide | Estado | Dónde se guarda |
|---|---|---|---|
| 🏟️ **Equipos** | Rendimiento del club (V-E-D) | ✅ Funcionando | SQLite `equipos`, `historial_partidos` |
| 👤 **Jugadores** | Rendimiento individual por posición | 🟡 Inicial (solo eventos) | SQLite + Preferences |
| 🔀 **Fusión** | ELO combinado equipo + posición | ⛔ Pendiente | — |

> **Regla de oro:** un arquero nunca compite contra un delantero. Cada posición tiene su propia liga.

---

## 🏟️ 2. Sistema ELO de Equipos

### 🎯 Objetivo
Medir el nivel real de cada club partido a partido, independiente de los jugadores.

### 📐 Fórmula
```
ELO nuevo = ELO actual + K × (Resultado real − Resultado esperado)
Resultado esperado = 1 / (1 + 10^((ELO rival − ELO propio) / 400))
```
- **K = 32** (sensibilidad del cambio)
- **Resultado real:** victoria = 1 · empate = 0.5 · derrota = 0

### 📊 Escala nueva (propuesta)
| Punto | Valor |
|---|---|
| 🎯 Punto medio (inicio) | **0** |
| 🟢 Techo | **+5000** |
| 🔴 Piso | **−5000** |
| Clamp | Se aplica después de cada partido |

### 🗃️ Datos que guarda
- `equipos`: id, nombre, ELO actual
- `historial_partidos`: id_partido, local, visitante, goles, fecha, `procesado`
- `elo_historico`: equipo, año, ELO al cierre
- **V-E-D** (victorias, empates, derrotas) por equipo

### ⚙️ Cómo se alimenta
1. `fetchMatchEvents` extrae resultado, equipos y fecha del reporte de partido.
2. `procesarPartido` es **idempotente** (un partido no se cuenta dos veces).
3. `fetchRecentMatches` trae los últimos 3 partidos del club.
4. Script histórico (`generate_liga_argentina.cjs`) recorre 1980–2025 con checkpoints.

### ✅ Lo que ya funciona
- Cálculo verificado fila por fila en SQLite.
- Deduplicación por `id_partido`.
- Filtro por equipo y por año en la UI.
- Gráfica SVG del historial de ELO del club.

### 🚧 Lo que falta
- 🏟️ Pestaña dedicada **"Ranking de Equipos"** (solo escudo + V-E-D + ELO).
- 🔄 Pasar la escala de 1500 a **0 / ±5000** en script y app.
- 📜 Correr el script completo 1980–2025 y sembrar la base.
- 🧱 Clamp en `calcularNuevoElo` para no saturar los bordes.

---

## 👤 3. Sistema ELO de Jugadores

### 🎯 Objetivo
Medir el rendimiento individual **dentro de su posición**, sin heredar el ELO del club.

### 🧩 Posiciones (ligas separadas)
| 🥅 Arquero | 🛡️ Defensa | 🎨 Medio | ⚡ Ataque |
|---|---|---|---|
| Arquero | Lateral Izq. / Der. | Pivote | Extremo Izq. / Der. |
| | Defensa Central | Mediocentro | Delantero Centro |
| | Líbero | Mediocentro Ofensivo | Mediapunta |
| | | Interior Izq. / Der. | |

> Cada posición tiene su propio ranking. El #1 de arqueros no compite con el #1 de delanteros.

### 📐 Fórmula actual (inicial)
```
ELO jugador = ELO base (0) + bonus por eventos
```
**Bonus por evento (temporal, en revisión):**
| Evento | Puntos |
|---|---|
| 🟨 Amarilla | −4 |
| 🟥 Roja | −12 |
| ❌ Penal fallado | −10 |
| 🔁 Entrar de cambio | +2 |
| 🔁 Salir | +1 |
| Clamp | [−30, +15] por partido |

### 🗃️ Datos que guarda
- `elo_jugadores`: jugador_id, nombre, posición, ELO actual, bonus, ELO por año
- Estadísticas agregadas: partidos, goles, asistencias, minutos (vía API JSON `/ceapi/performance-game/{id}`)
- Eventos recientes: tarjetas, penales, cambios

### ⚙️ Cómo se alimenta
1. Ranking scrapeado (250 jugadores, posiciones normalizadas).
2. `fetchPlayerStats` → API JSON de Transfermarkt.
3. `fetchPlayerRecentEvents` → club → últimos partidos → eventos del jugador.

### ✅ Lo que ya funciona
- Modal de detalle con gráfica SVG, rendimiento y últimos partidos.
- Filtros por posición, equipo y año.
- Escudos, fotos nítidas y badges de nacionalidad.

### 🚧 Lo que falta
- ❌ **No heredar el ELO del equipo** (ahora mismo lo toma prestado).
- 🧮 Fórmula real basada en **minutos, goles, asistencias** (no solo tarjetas).
- 📉 **Decaimiento anual:** si no junta minutos en un año → baja ELO.
- 💸 **Ajuste por valor de mercado:** si baja su precio en traspaso/renovación → baja ELO.
- 📊 Guardar `elo_por_anio` del jugador en SQLite.
- 🏆 Ranking de jugadores por posición ordenado por ELO propio.

---

## 🔀 4. Fusión (etapa futura)

Cuando ambas capas estén pobladas, se combinarán con pesos por posición:

| Posición | Peso equipo | Peso jugador |
|---|---|---|
| 🥅 Arquero | 50% | 50% |
| 🛡️ Defensa | 50% | 50% |
| 🎨 Medio | 40% | 60% |
| ⚡ Delantero | 30% | 70% |

> **Estado:** ⛔ No implementado. Primero hay que llenar datos.

---

## 🗺️ 5. Guía de mejoras (prioridad)

### 🔥 Prioridad 1 — Ordenar la base
- [ ] Cambiar escala a **0 / ±5000** en script y app.
- [ ] Clamp en `calcularNuevoElo`.
- [ ] Separar tablas `elo_equipos` y `elo_jugadores` (sin fusión).
- [ ] Quitar herencia del ELO del equipo en la tarjeta del jugador.

### 🏟️ Prioridad 2 — Ranking de Equipos
- [ ] Nueva pestaña "Equipos": escudo + nombre + V-E-D + ELO.
- [ ] Modal de equipo con historial por año.
- [ ] Orden por ELO descendente.

### 📜 Prioridad 3 — Llenar con datos
- [ ] Correr script 1980–2025 con checkpoints.
- [ ] Embeber `historico_equipos.json` en la app.
- [ ] Importar a SQLite al primer arranque.

### 👤 Prioridad 4 — ELO de Jugadores real
- [ ] Fórmula con minutos, goles, asistencias.
- [ ] Decaimiento anual por falta de minutos.
- [ ] Ajuste por baja de valor de mercado.
- [ ] Guardar `elo_por_anio` del jugador.

### 🔀 Prioridad 5 — Fusión y pulido
- [ ] Fusionar ELO equipo + jugador con pesos por posición.
- [ ] Notificaciones cuando un jugador sube/baja de ELO.
- [ ] Script histórico para clubes del Top 10 (Europa).

---

## 🧱 6. Arquitectura actual

```
┌─────────────────────────────────────────────┐
│  UI (React + Ionic)                          │
│  Home · PlayerDetail · Configuración         │
└───────────────┬─────────────────────────────┘
                │
┌───────────────▼─────────────────────────────┐
│  Servicios TS                                │
│  ranking.service · elo.service · github      │
└───────────────┬─────────────────────────────┘
                │
┌───────────────▼─────────────────────────────┐
│  Plugin nativo (Kotlin)                      │
│  TransfermarktScraperPlugin                  │
│  · fetchRanking · fetchPlayerStats           │
│  · fetchMatchEvents · fetchRecentMatches     │
└───────────────┬─────────────────────────────┘
                │
┌───────────────▼─────────────────────────────┐
│  Persistencia                                │
│  SQLite (elo_futbol) + Preferences           │
└─────────────────────────────────────────────┘
```

---

## 📌 7. Resumen en una línea

> **Equipos**: ELO por V-E-D, escala 0/±5000, SQLite + historial 1980–2025.
> **Jugadores**: ELO propio por posición (hoy solo eventos), sin heredar del club.
> **Fusión**: pendiente, con pesos por posición cuando ambas capas tengan datos.

---
