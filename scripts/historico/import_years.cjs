#!/usr/bin/env node
/**
 * import_years.cjs
 *
 * Acumula los JSON anuales (scripts/historico/data/{anio}.json) en los
 * archivos consolidados historico_equipos.json y historico_jugadores.json.
 *
 * Uso:
 *   node scripts/historico/import_years.cjs 2024 2024
 *   node scripts/historico/import_years.cjs 1980 2025
 *
 * Si falta el JSON de un año, intenta generarlo llamando a generate_year.cjs.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const OUT_DIR = path.join(ROOT, 'output');
const EQUIPOS_OUT = path.join(OUT_DIR, 'historico_equipos.json');
const JUGADORES_OUT = path.join(OUT_DIR, 'historico_jugadores.json');
const CHECKPOINT = path.join(ROOT, 'checkpoint_import.json');

const args = process.argv.slice(2);
const start = parseInt(args[0], 10);
const end = parseInt(args[1] || args[0], 10);
if (isNaN(start) || isNaN(end)) { console.error('Uso: import_years.cjs <inicio> <fin>'); process.exit(1); }

function loadCheckpoint() { try { return JSON.parse(fs.readFileSync(CHECKPOINT, 'utf8')); } catch { return { lastYear: null }; } }
function saveCheckpoint(cp) { fs.writeFileSync(CHECKPOINT, JSON.stringify(cp)); }

function ensureYear(year) {
  const f = path.join(DATA_DIR, `${year}.json`);
  if (fs.existsSync(f)) return f;
  console.log(`[gen] Generando ${year}...`);
  const r = spawnSync(process.execPath, [path.join(ROOT, 'generate_year.cjs'), String(year)], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`generate_year falló para ${year}`);
  return f;
}

function main() {
  if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

  const cp = loadCheckpoint();
  const startYear = cp.lastYear ? cp.lastYear + 1 : start;

  // Acumuladores: teamName -> { id, nombre, escudo, elo_por_anio: {year: elo}, v/e/d por año? guardamos último }
  const teams = new Map();
  const playersArg = new Map();
  const playersExt = new Map();

  // Cargar consolidado previo si existe (para no perder años ya acumulados)
  if (fs.existsSync(EQUIPOS_OUT)) {
    try {
      const prev = JSON.parse(fs.readFileSync(EQUIPOS_OUT, 'utf8'));
      const arr = Array.isArray(prev) ? prev : (prev.equipos || []);
      for (const t of arr) teams.set(t.nombre || t.id, { ...t, elo_por_anio: t.elo_por_anio || {} });
    } catch (e) { console.log('   (no se pudo leer consolidado previo:', e.message, ')'); }
  }

  for (let y = Math.min(startYear, start); y <= end; y++) {
    if (y < start) continue;
    console.log(`\n=== Acumulando ${y} ===`);
    try {
      const f = ensureYear(y);
      const data = JSON.parse(fs.readFileSync(f, 'utf8'));

      for (const eq of (data.equipos || [])) {
        const key = eq.nombre || eq.id;
        if (!teams.has(key)) teams.set(key, { id: eq.id, nombre: eq.nombre, escudo: eq.escudo, elo_por_anio: {} });
        const t = teams.get(key);
        t.escudo = t.escudo || eq.escudo;
        t.elo_por_anio[y] = eq.elo;
        // guardar v/e/d del último año disponible
        t.v = eq.v; t.e = eq.e; t.d = eq.d;
      }

      for (const p of (data.jugadores_argentinos || [])) {
        const key = p.nombre;
        if (!playersArg.has(key)) playersArg.set(key, { nombre: p.nombre, posicion: p.posicion || '', elo_por_anio: {} });
        playersArg.get(key).elo_por_anio[y] = p.elo || 0;
      }
      for (const p of (data.jugadores_extranjeros || [])) {
        const key = p.nombre;
        if (!playersExt.has(key)) playersExt.set(key, { nombre: p.nombre, posicion: p.posicion || '', elo_por_anio: {} });
        playersExt.get(key).elo_por_anio[y] = p.elo || 0;
      }

      cp.lastYear = y;
      saveCheckpoint(cp);
      console.log(`   OK ${ (data.equipos||[]).length } equipos, ${ (data.jugadores_argentinos||[]).length } jug. ARG`);
    } catch (e) {
      console.log('   ERROR:', e.message);
      saveCheckpoint(cp);
      break;
    }
  }

  // Escribir consolidados
  const equiposArr = [...teams.values()].map(t => ({
    id: t.id, nombre: t.nombre, escudo: t.escudo,
    v: t.v || 0, e: t.e || 0, d: t.d || 0,
    elo_por_anio: t.elo_por_anio,
  }));
  fs.writeFileSync(EQUIPOS_OUT, JSON.stringify({ equipos: equiposArr }, null, 2));
  console.log(`\nEscrito ${EQUIPOS_OUT} (${equiposArr.length} equipos)`);

  const jugadoresArr = [...playersArg.values(), ...playersExt.values()];
  fs.writeFileSync(JUGADORES_OUT, JSON.stringify({ jugadores: jugadoresArr }, null, 2));
  console.log(`Escrito ${JUGADORES_OUT} (${jugadoresArr.length} jugadores)`);
}

main();