#!/usr/bin/env node
/**
 * generate_seleccion_argentina.cjs
 *
 * Calcula el ELO histórico completo de la Selección Argentina (TM verein 3437)
 * desde la primera temporada con datos hasta 2025, en orden cronológico
 * ascendente, usando únicamente las páginas `spielplan` de Transfermarkt.
 *
 * Uso:
 *   node scripts/historico/generate_seleccion_argentina.cjs [--from 1901] [--to 2025]
 *   node scripts/historico/generate_seleccion_argentina.cjs --id 3449 --slug uruguay --nombre Uruguay
 *
 * Salida:
 *   public/historico/selecciones_elo/{id}.json
 *
 * Checkpoints por temporada en scripts/historico/checkpoint/seleccion_{id}.json:
 * si la corrida se corta (403/429/captcha o cierre manual), volver a ejecutar
 * reanuda desde la última temporada procesada.
 *
 * ELO (definido en el prompt del proyecto):
 *   - Base 0, clamp ±5000. Rival siempre con ELO 0 (seguimiento de una sola
 *     selección: el rating acumula resultados contra el campo).
 *   - K por torneo: Mundial 60, Copa América/continental 50, Eliminatorias 40,
 *     otros torneos 30, amistosos 20. Multiplicado por la instancia: final ×1,5,
 *     semifinal ×1,3, cuartos ×1,2, octavos ×1,1, fase de grupos ×1,0.
 *   - dr = elo - 0 + (local ? +100 : visitante ? -100 : 0)
 *   - E = 1 / (1 + 10^(-dr/400)); S = 1 / 0.5 / 0 (victoria en penales = 1).
 *   - Ajuste por diferencia de goles: factor = gd==0 ? 1 : 1 + 0.5*log2(gd).
 *   - delta = K * instancia * factor * (S - E)
 *
 * Delays: 3–5 s entre temporadas (TM no bloqueó a ese ritmo en las pruebas;
 * ante 403/429/captcha se guarda el checkpoint y se detiene).
 */

const fs = require('fs');
const path = require('path');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const BASE = 'https://www.transfermarkt.com.ar';
let SELECCION_ID = 3437;
let SELECCION_SLUG = 'argentinien';
let SELECCION_NOMBRE = 'Argentina';
const ROOT = path.join(__dirname, '..', '..');
const OUT_DIR = path.join(ROOT, 'public', 'historico', 'selecciones_elo');
let OUT_FILE = path.join(OUT_DIR, '3437.json');
let CHECKPOINT_FILE = path.join(__dirname, 'checkpoint', 'seleccion_3437.json');

function parseArgs() {
  const args = process.argv.slice(2);
  const out = { from: 1901, to: 2025, id: 3437, slug: 'argentinien', nombre: 'Argentina' };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--from') out.from = parseInt(args[++i], 10);
    else if (args[i] === '--to') out.to = parseInt(args[++i], 10);
    else if (args[i] === '--id') out.id = parseInt(args[++i], 10);
    else if (args[i] === '--slug') out.slug = args[++i];
    else if (args[i] === '--nombre') out.nombre = args[++i];
    else if (args[i] === '--recalcular') out.recalcular = true;
  }
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const delay = () => sleep(3000 + Math.floor(Math.random() * 2000));

class BlockedError extends Error {}

const strip = (s) =>
  s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

async function fetchHtml(url) {
  let res;
  try {
    res = await fetch(url, {
      headers: { 'User-Agent': UA, 'Accept-Language': 'es-AR,es;q=0.9,en;q=0.8' },
      redirect: 'follow',
    });
  } catch (e) {
    throw new Error(`fetch falló (${e.message}) en ${url}`);
  }
  if (res.status === 403 || res.status === 429) {
    throw new BlockedError(`HTTP ${res.status} en ${url}`);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status} en ${url}`);
  const html = await res.text();
  const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || '';
  const blockedLike =
    /captcha|are you a robot|bitte bestätigen|unusual traffic/i.test(html) ||
    (/error/i.test(title) && !/plan de encuentros/i.test(title));
  if (blockedLike) throw new BlockedError(`posible bloqueo/captcha en ${url} (title: ${title})`);
  return html;
}

/** K según el nombre de la competición (página en español). */
function kPorTorneo(nombre) {
  const n = nombre.toLowerCase();
  if (/amistoso|friendly/.test(n)) return 20;
  if (/eliminatorias|clasificatorias|qualif/.test(n)) return 40;
  if (/mundo|world cup|weltmeisterschaft/.test(n)) return 60;
  if (/copa am[eé]rica|sudamericano|eurocopa|copa oro|gold cup|africana|africa cup|asi[aá]tica|asian cup|oceania/.test(n)) return 50;
  return 30;
}

/** "vie 22/03/2024" -> {fecha:'2024-03-22', anio:2024} */
function parseFecha(txt) {
  const m = txt.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return null;
  const [, d, mo, y] = m;
  return {
    fecha: `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`,
    anio: Number(y),
  };
}

/**
 * Extrae [{competicion, partidos:[{fecha, anio, rival, condicion, gf, gc, detalle}]}]
 * de una página spielplan. Las tablas de partidos van en el mismo orden que
 * los nombres de competición del cuadro resumen.
 */
function parseSpielplan(html) {
  const tables = [...html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi)].map((m) => m[1]);
  if (tables.length === 0) return [];

  // Nombres de competición: imgs con title en filas sin celdas del cuadro resumen.
  const summary = tables.find((t) => /Balance total|Resultados en casa|Partidos/.test(strip(t)));
  const compNames = [];
  if (summary) {
    const rows = [...summary.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => m[1]);
    for (const row of rows) {
      const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)];
      if (cells.length > 0) continue;
      const imgTitle = row.match(/<img[^>]+title="([^"]+)"/);
      if (imgTitle && imgTitle[1] !== '&nbsp;') compNames.push(imgTitle[1].trim());
    }
  }

  const matchTables = [];
  for (const table of tables) {
    const rows = [...table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => m[1]);
    const partidos = [];
    for (const row of rows) {
      const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => strip(m[1]));
      const fechaIdx = cells.findIndex((c) => /\d{1,2}\/\d{1,2}\/\d{4}/.test(c));
      // Marcador: última celda "g:g" posterior a la fecha. Solo se excluye la
      // celda horaria inmediata a la fecha ("21:00" a secas); excluir todo
      // "^\d{1,2}:\d{2}$" perdería marcadores como 2:10.
      const scoreIdx = cells.reduce((acc, c, i) => {
        if (i <= fechaIdx) return acc;
        if (/^\d+:\d+/.test(c) && !(i === fechaIdx + 1 && /^\d{1,2}:\d{2}$/.test(c))) return i;
        return acc;
      }, -1);
      if (scoreIdx < 0) continue;
      const f = fechaIdx >= 0 ? parseFecha(cells[fechaIdx]) : null;
      if (!f) continue;
      // Instancia/ronda: celda anterior a la fecha ("Grupo A", "Final", ...).
      const etapa = fechaIdx > 0 && cells[0] ? cells[0] : null;
      const condicion = cells.includes('H') ? 'H' : cells.includes('A') ? 'A' : 'N';
      // Rival: anchor a /verein/<id> dentro de la fila.
      const oppLink = row.match(/<a[^>]+href="[^"]*\/startseite\/verein\/(\d+)[^"]*"[^>]*>([^<]+)<\/a>/);
      const rival = oppLink ? oppLink[2].trim() : cells[condicion === 'N' ? 5 : cells.indexOf(condicion) + 3] || '';
      const score = cells[scoreIdx].match(/^(\d+):(\d+)/);
      if (!rival || !score) continue;
      const detalle = cells[scoreIdx].replace(/^\d+:\d+/, '').trim();
      // El resultado va en orden local:visitante. gf/gc desde Argentina:
      const golesLocal = Number(score[1]);
      const golesVisita = Number(score[2]);
      const esLocal = condicion === 'H';
      // Sin marcador H/A (raro): TM lista a Argentina primero en casa.
      const gf = esLocal || condicion === 'N' ? golesLocal : golesVisita;
      const gc = esLocal || condicion === 'N' ? golesVisita : golesLocal;
      partidos.push({
        fecha: f.fecha,
        anio: f.anio,
        rival,
        rivalId: oppLink ? Number(oppLink[1]) : null,
        condicion,
        etapa,
        gf,
        gc,
        detalle,
      });
    }
    if (partidos.length > 0) matchTables.push(partidos);
  }

  return matchTables.map((partidos, i) => ({
    nombre: compNames[i] || 'Competición',
    partidos,
  }));
}

function factorGoles(gf, gc) {
  const gd = Math.abs(gf - gc);
  if (gd === 0) return 1;
  return 1 + 0.5 * Math.log2(gd);
}

function clampElo(elo) {
  return Math.max(-5000, Math.min(5000, elo));
}

/**
 * Multiplicador de K según la instancia (ronda) del partido.
 * Fase de grupos / ronda regular ×1,0; octavos ×1,1; cuartos ×1,2;
 * semifinales ×1,3; final ×1,5. El tercer puesto se trata como ronda
 * regular (×1,0).
 */
function multiInstancia(etapa) {
  const e = String(etapa ?? '').trim().toLowerCase();
  if (!e) return 1;
  // Se evalúa de más específica a más genérica: "Octavos de final" y
  // "Cuartos de final" no deben caer en el ×1,5 de una final pura.
  if (/final/.test(e) && !/(octavos|cuartos|semifinal)/.test(e)) return 1.5;
  if (/semifinal/.test(e)) return 1.3;
  if (/cuartos/.test(e)) return 1.2;
  if (/octavos/.test(e)) return 1.1;
  return 1;
}

/** Procesa todos los partidos en orden cronológico y arma la salida. */
function calcularElo(partidosPorCompeticion) {
  const todos = [];
  const vistos = new Set();
  for (const grupo of partidosPorCompeticion) {
    const k = kPorTorneo(grupo.nombre);
    for (const p of grupo.partidos) {
      // TM a veces lista el mismo partido dos veces en la misma página.
      const key = `${p.fecha}|${p.rival}|${p.gf}-${p.gc}|${p.condicion}`;
      if (vistos.has(key)) continue;
      vistos.add(key);
      todos.push({ ...p, torneo: grupo.nombre, k });
    }
  }
  todos.sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));

  let elo = 0;
  const porAnio = new Map();
  const porTorneo = new Map();
  const resumen = { pj: 0, victorias: 0, empates: 0, derrotas: 0, gf: 0, gc: 0 };
  const partidos = [];

  for (const p of todos) {
    const s = p.gf > p.gc ? 1 : p.gf === p.gc ? 0.5 : 0;
    const multi = multiInstancia(p.etapa);
    const dr = elo + (p.condicion === 'H' ? 100 : p.condicion === 'A' ? -100 : 0);
    const esperado = 1 / (1 + Math.pow(10, -dr / 400));
    const eloAntes = elo;
    elo = clampElo(elo + p.k * multi * factorGoles(p.gf, p.gc) * (s - esperado));
    partidos.push({
      fecha: p.fecha,
      rival: p.rival,
      rivalId: p.rivalId ?? null,
      condicion: p.condicion,
      etapa: p.etapa || null,
      torneo: p.torneo,
      k: p.k,
      multiInstancia: multi,
      gf: p.gf,
      gc: p.gc,
      detalle: p.detalle || '',
      resultado: s === 1 ? 'V' : s === 0.5 ? 'E' : 'D',
      deltaElo: Math.round((elo - eloAntes) * 10) / 10,
      eloDespues: Math.round(elo),
    });

    if (!porAnio.has(p.anio)) {
      porAnio.set(p.anio, { anio: p.anio, elo: 0, pj: 0, victorias: 0, empates: 0, derrotas: 0, gf: 0, gc: 0 });
    }
    const ya = porAnio.get(p.anio);
    ya.pj++; ya.gf += p.gf; ya.gc += p.gc;
    if (s === 1) { ya.victorias++; resumen.victorias++; }
    else if (s === 0.5) { ya.empates++; resumen.empates++; }
    else { ya.derrotas++; resumen.derrotas++; }
    ya.elo = Math.round(elo);

    if (!porTorneo.has(p.torneo)) porTorneo.set(p.torneo, { nombre: p.torneo, k: p.k, pj: 0 });
    porTorneo.get(p.torneo).pj++;

    resumen.pj++; resumen.gf += p.gf; resumen.gc += p.gc;
  }

  return {
    elo,
    resumen,
    partidos,
    eloPorAnio: [...porAnio.values()].sort((a, b) => a.anio - b.anio),
    porTorneo: [...porTorneo.values()].sort((a, b) => b.pj - a.pj),
    recientes: todos.slice(-10).reverse().map((p) => ({
      fecha: p.fecha,
      rival: p.rival,
      condicion: p.condicion,
      gf: p.gf,
      gc: p.gc,
      torneo: p.torneo,
      resultado: p.gf > p.gc ? 'V' : p.gf === p.gc ? 'E' : 'D',
    })),
  };
}

const CHECKPOINT_VERSION = 2; // v2: incluye `etapa` por partido

function loadCheckpoint() {
  try {
    if (fs.existsSync(CHECKPOINT_FILE)) {
      const data = JSON.parse(fs.readFileSync(CHECKPOINT_FILE, 'utf8'));
      if (data && data.seleccionId === SELECCION_ID && data.version === CHECKPOINT_VERSION) {
        return data;
      }
      console.warn('checkpoint de otra versión, arrancando de cero.');
    }
  } catch (e) {
    console.warn('checkpoint ilegible, arrancando de cero:', e.message);
  }
  return { version: CHECKPOINT_VERSION, seleccionId: SELECCION_ID, done: {}, order: [] };
}

function saveCheckpoint(cp) {
  cp.version = CHECKPOINT_VERSION;
  fs.mkdirSync(path.dirname(CHECKPOINT_FILE), { recursive: true });
  fs.writeFileSync(CHECKPOINT_FILE, JSON.stringify(cp, null, 1));
}

async function main() {
  const { from, to, id, slug, nombre, recalcular } = parseArgs();
  SELECCION_ID = id;
  SELECCION_SLUG = slug;
  SELECCION_NOMBRE = nombre;
  OUT_FILE = path.join(OUT_DIR, `${SELECCION_ID}.json`);
  CHECKPOINT_FILE = path.join(__dirname, 'checkpoint', `seleccion_${SELECCION_ID}.json`);
  const cp = loadCheckpoint();
  console.log(`${SELECCION_NOMBRE} (${SELECCION_ID}) ${from}–${to}. Temporadas ya hechas: ${Object.keys(cp.done).length}`);

  // --recalcular: no re-scrapea, solo recalcula la serie desde el checkpoint.
  if (recalcular) {
    const grupos = [];
    for (let anio = from; anio <= to; anio++) {
      const gs = cp.done[String(anio)];
      if (Array.isArray(gs)) grupos.push(...gs);
    }
    calcularYGuardar(grupos);
    process.exit(0);
  }

  for (let anio = from; anio <= to; anio++) {
    if (cp.done[String(anio)]) {
      continue;
    }
    const url = `${BASE}/${SELECCION_SLUG}/spielplan/verein/${SELECCION_ID}/saison_id/${anio}`;
    let html;
    try {
      html = await fetchHtml(url);
    } catch (e) {
      if (e instanceof BlockedError) {
        saveCheckpoint(cp);
        console.error(`\nDETENIDO por bloqueo en ${anio}: ${e.message}`);
        console.error('Checkpoint guardado. Reejecutar para reanudar.');
        process.exit(2);
      }
      console.warn(`  ${anio}: error (${e.message}), reintento en 12 s...`);
      await sleep(12000);
      try {
        html = await fetchHtml(url);
      } catch (e2) {
        if (e2 instanceof BlockedError) {
          saveCheckpoint(cp);
          console.error(`\nDETENIDO por bloqueo en ${anio}: ${e2.message}`);
          process.exit(2);
        }
        console.warn(`  ${anio}: sin datos tras reintento (${e2.message}), salteando.`);
        cp.done[String(anio)] = [];
        saveCheckpoint(cp);
        await delay();
        continue;
      }
    }

    const grupos = parseSpielplan(html);
    const nPartidos = grupos.reduce((n, g) => n + g.partidos.length, 0);
    cp.done[String(anio)] = grupos;
    saveCheckpoint(cp);
    console.log(`  ${anio}: ${grupos.map((g) => `${g.nombre} (${g.partidos.length})`).join(', ') || 'sin partidos'} — total ${nPartidos}`);
    await delay();
  }

  // Armar la lista plana de grupos desde el checkpoint (solo rango pedido).
  const grupos = [];
  for (let anio = from; anio <= to; anio++) {
    const gs = cp.done[String(anio)];
    if (Array.isArray(gs)) grupos.push(...gs);
  }

  calcularYGuardar(grupos);
}

function calcularYGuardar(grupos) {
  const { elo, resumen, partidos, eloPorAnio, porTorneo, recientes } = calcularElo(grupos);
  const aniosConDatos = eloPorAnio.map((y) => y.anio);

  const out = {
    seleccionId: SELECCION_ID,
    nombre: SELECCION_NOMBRE,
    fuente: 'Transfermarkt spielplan (verein/3437), recorrido cronológico ascendente',
    elo_actual: Math.round(elo),
    primer_anio: aniosConDatos.length ? Math.min(...aniosConDatos) : null,
    ultimo_anio: aniosConDatos.length ? Math.max(...aniosConDatos) : null,
    resumen,
    elo_por_anio: eloPorAnio,
    por_competencia: porTorneo,
    partidos,
    partidos_recientes: recientes,
  };

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(out, null, 2) + '\n');
  console.log(`\nEscrito ${OUT_FILE}`);
  console.log(`ELO actual: ${out.elo_actual} | ${resumen.pj} PJ (V${resumen.victorias} E${resumen.empates} D${resumen.derrotas}) GF ${resumen.gf} GC ${resumen.gc}`);
  console.log(`Primer año con datos: ${out.primer_anio} | Último: ${out.ultimo_anio}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
