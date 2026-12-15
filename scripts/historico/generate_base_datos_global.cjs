#!/usr/bin/env node
/**
 * generate_base_datos_global.cjs
 *
 * Base de Datos global multilateral (spec ELO v2.0, docs/sistema-elo.md §5.2):
 * junta TODOS los partidos internacionales desde 1872 (primer oficial:
 * Escocia 0-0 Inglaterra, 30/11/1872, reglas FA — no Sheffield) hacia
 * adelante, los ordena cronológicamente y los procesa partido a partido
 * actualizando el ELO de AMBOS equipos con el rating real del rival en
 * ese instante (suma cero, base 0, clamp ±5000). Nunca hacia atrás.
 * Partidos anteriores al primer oficial que TM publique (ej. 1870-1871)
 * se marcan `oficial:false` y usan W atenuado (ver Reglas ELO abajo).
 *
 * Fuente por partido: páginas `spielplan` de Transfermarkt de cada selección
 * (`saison_id/{anio}`). Como un partido aparece en la página de ambos
 * equipos, se canonicaliza (local/visitante + goles) y se deduplica por
 * fecha + par + marcador; si dos páginas cuentan el mismo partido con un
 * marcador distinto, se registra el conflicto en `index.json` y se conserva
 * la primera versión (orden determinista: año, id de selección).
 *
 * Cierre de selecciones por temporada: además de las semillas (top 50 de
 * `public/historico/selecciones.json` + Irlanda 3509, continuidad histórica
 * del equipo de la isla usado por TM para 1888+), todo rival que aparezca en
 * una página se encola y se scrapea también esa temporada. Así 1888 cierra
 * con 4 selecciones (Inglaterra, Escocia, Gales, Irlanda) y los años
 * siguientes agregan selecciones a medida que aparecen, sin lista fija.
 *
 * Uso:
 *   node scripts/historico/generate_base_datos_global.cjs --from 1870 --to 1872 --seed-ids 3299,3380
 *   node scripts/historico/generate_base_datos_global.cjs --from 1888 --to 1890
 *   node scripts/historico/generate_base_datos_global.cjs --from 1870 --to 1890 --recalcular
 *   node scripts/historico/generate_base_datos_global.cjs --from 1888 --to 1890 --clubes
 *
 * `--clubes` scrapea además los torneos oficiales de clubes con página
 * `gesamtspielplan` en TM (FA Cup FAC, SFA Cup SFA y First Division EFD1;
 * la Football Alliance NO existe como competición en TM — verificado: el
 * spielplan 1889/90 de The Wednesday solo lista FA Cup). Sus temporadas
 * (saison_id) van de `from-1` a `to-1` porque una temporada cruza el cambio
 * de año (semis/final caen en el año calendario siguiente). Los clubes
 * corren su PROPIO multilateral suma cero en paralelo (nunca juegan contra
 * selecciones, así que los pools no se mezclan ni se pisan ratings) y
 * salen en los mismos `{anio}.json` con `clase:'club'` + lista `clubes`
 * de ELO al cierre, además de `clubes_global.json`. Sin `--clubes` no se
 * scrapea nada nuevo, pero el cálculo de clubes ya presente en el
 * checkpoint se sigue emitiendo en cada corrida.
 *
 * `--seed-ids <ids,ids>` limita la cola inicial de semillas (el cierre por
 * rivales sigue activo): en 1870-1872 solo existen Inglaterra/Escocia, así
 * que no hace falta scrapear las 51 semillas esos años.
 * `--alineaciones` baja además la formación (`aufstellung`) de cada partido
 * canónico (checkpoint por partido en `cp.detalles`) y la embebe en la
 * salida; combina con `--recalcular` para no re-scrapear los spielplan.
 *
 * `--recalcular` no re-scrapea: recomputa el multilateral desde el
 * checkpoint (útil tras cambiar reglas/K/instancia).
 *
 * Salida (embebida en la app, pestaña Base de Datos):
 *   public/historico/base_datos/index.json            estado + resumen por año
 *   public/historico/base_datos/{anio}.json           partidos con ΔELO + ELO al cierre
 *   public/historico/base_datos/selecciones_global.json  serie por selección
 *     (mismo formato que selecciones_elo/{id}.json: elo_actual al cierre del
 *      último año procesado, resumen, elo_por_anio, partidos)
 *
 * Al agregar un año nuevo hay que importar su JSON en
 * `src/services/elo.service.ts` (BASE_DATOS_ANIOS_EMBEDDED).
 *
 * Checkpoints por temporada+selección en
 * `scripts/historico/checkpoint/base_datos_global.json` (gitignoreado):
 * ante 403/429/captcha se guarda y se detiene; reejecutar reanuda.
 *
 * Reglas ELO (idénticas a generate_seleccion_argentina.cjs, docs §1-2):
 *   K por torneo (Mundial 60, continental 50, eliminatorias 40, otros 30,
 *   amistosos 20) × instancia (final 1.5, semi 1.3, cuartos 1.2, octavos
 *   1.1, grupos 1.0) × factor de goles (1 + 0.5·log2(gd)) × (S − E).
 *   Localía +100 en `dr` del local (−100 del visitante); sede neutral sin
 *   ajuste. Penales/prórroga: vale el marcador publicado por TM.
 *   Oficialidad: fecha < 1872-11-30 => `oficial:false` (W atenuado hacia el
 *   empate: ganador 0.75, perdedor 0.25, empate 0.5/0.5 — invertir esos
 *   valores premiaría al perdedor con ΔELO positivo). Oficiales: 1/0.5/0
 *   según el marcador publicado por TM.
 *   En 1872 y 1888-1890 TM lista estos partidos como "Partidos amistosos" (K20)
 *   y sin instancia ni alineaciones: `jugadores` queda en 0 y la app lo
 *   muestra como "Sin datos de jugadores para este año".
 *
 * Delays: 3–5 s entre páginas (mismo ritmo probado en[generate_seleccion]).
 */

const fs = require('fs');
const path = require('path');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const BASE = 'https://www.transfermarkt.com.ar';
const ROOT = path.join(__dirname, '..', '..');
const OUT_DIR = path.join(ROOT, 'public', 'historico', 'base_datos');
const CHECKPOINT_FILE = path.join(__dirname, 'checkpoint', 'base_datos_global.json');
const CHECKPOINT_VERSION = 1;
const ELO_VERSION = '2.0-multilateral';
/** Primer partido internacional oficial (Escocia 0-0 Inglaterra, reglas FA). */
const FIRST_OFFICIAL_FECHA = '1872-11-30';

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
  // El British Home Championship (1884+) no es competición de TM: sus
  // partidos aparecen en los spielplan como amistosos. Se rotulan con ese
  // nombre en la salida (ver canonicalizar) pero conservan K20, así los
  // ratings de selecciones 1888-1890 no cambian.
  if (/home championship/.test(n)) return 20;
  // Torneos oficiales de clubes (docs §10): bucket "otros torneos" K30.
  if (/fa cup|sfa cup|first division/.test(n)) return 30;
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
 * Extrae [{competicion, partidos:[{fecha, anio, rival, rivalId, rivalSlug,
 * condicion, etapa, gf, gc, detalle, matchId}]}] de una página spielplan.
 * `matchId` es el id del informe (`/spielbericht/index/spielbericht/{id}`),
 * puerta a la página de formación (`/x/aufstellung/spielbericht/{id}`).
 * gf/gc siempre desde el dueño de la página (igual que el script individual).
 */
function parseSpielplan(html) {
  const tables = [...html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi)].map((m) => m[1]);
  if (tables.length === 0) return [];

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
      // celda horaria inmediata a la fecha ("10:42"): excluir todo
      // "^\d{1,2}:\d{2}$" perdería marcadores como 2:10 (Irlanda-Escocia 1888).
      const scoreIdx = cells.reduce((acc, c, i) => {
        if (i <= fechaIdx) return acc;
        if (/^\d+:\d+/.test(c) && !(i === fechaIdx + 1 && /^\d{1,2}:\d{2}$/.test(c))) return i;
        return acc;
      }, -1);
      if (scoreIdx < 0) continue;
      const f = fechaIdx >= 0 ? parseFecha(cells[fechaIdx]) : null;
      if (!f) continue;
      const etapa = fechaIdx > 0 && cells[0] ? cells[0] : null;
      const condicion = cells.includes('H') ? 'H' : cells.includes('A') ? 'A' : 'N';
      const oppLink = row.match(
        /<a[^>]+href="([^"]*\/startseite\/verein\/(\d+)[^"]*)"[^>]*>([^<]+)<\/a>/,
      );
      const rivalSlug = oppLink ? (oppLink[1].split('/').filter(Boolean)[0] ?? null) : null;
      const rival = oppLink
        ? oppLink[3].trim()
        : cells[condicion === 'N' ? 5 : cells.indexOf(condicion) + 3] || '';
      const score = cells[scoreIdx].match(/^(\d+):(\d+)/);
      const matchIdTxt =
        row.match(/spielbericht\/index\/spielbericht\/(\d+)/)?.[1] ??
        row.match(/spielbericht\/(\d+)/)?.[1] ??
        null;
      if (!rival || !score) continue;
      const detalle = cells[scoreIdx].replace(/^\d+:\d+/, '').trim();
      // El marcador va en orden local:visitante.
      const golesLocal = Number(score[1]);
      const golesVisita = Number(score[2]);
      const esLocal = condicion === 'H';
      const gf = esLocal || condicion === 'N' ? golesLocal : golesVisita;
      const gc = esLocal || condicion === 'N' ? golesVisita : golesLocal;
      partidos.push({
        fecha: f.fecha,
        anio: f.anio,
        rival,
        rivalId: oppLink ? Number(oppLink[2]) : null,
        rivalSlug,
        condicion,
        etapa,
        matchId: matchIdTxt != null ? Number(matchIdTxt) : null,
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

// ---------------------------------------------------------------------
// Torneos oficiales de clubes 1870-1890 (páginas gesamtspielplan de TM)
// ---------------------------------------------------------------------

/**
 * Competiciones de clubes verificadas en TM para la época (docs §10):
 * - FAC (FA Cup): gesamtspielplan desde 1872/73 al menos; ronda real con
 *   36 partidos en 1889/90 (sin qualifying rounds).
 * - SFA (SFA Cup): ~126 partidos jugados en 1888/89 (+13 filas `-:-` sin
 *   jugar, se descartan contándolas).
 * - EFD1 (First Division -91/92): la Football League desde 1888/89.
 * La Football Alliance (1889-92) NO está en TM como competición.
 * `desdeSaison` = primera saison_id a scrapear si el rango pedido la cubre.
 */
const TORNEOS_CLUBES = [
  { codigo: 'FAC', tipo: 'pokalwettbewerb', slug: 'fa-cup', nombre: 'FA Cup', desdeSaison: 1871 },
  { codigo: 'SFA', tipo: 'pokalwettbewerb', slug: 'sfa-cup', nombre: 'SFA Cup', desdeSaison: 1873 },
  { codigo: 'EFD1', tipo: 'wettbewerb', slug: 'premier-league', nombre: 'First Division (- 91/92)', desdeSaison: 1888 },
];

const TORNEO_CLUB_POR_CODIGO = Object.fromEntries(TORNEOS_CLUBES.map((t) => [t.codigo, t]));

/**
 * Parsea una página `gesamtspielplan` de una competición de clubes.
 * Estructura verificada en TM (FAC 1889/90, EFD1 1888/89, SFA 1888/89):
 * una tabla por jornada (liga) o por grupo de rondas (copas); la fecha va
 * en la primera fila de cada grupo y se hereda a las siguientes; las filas
 * de un solo texto son encabezados de ronda ("1ª Ronda", "Final"...) o de
 * fecha. Filas `-:-` = sin jugar (se cuentan en `sinJugar` y se descartan).
 *
 * Corrección de fechas: TM publica años imposibles (ej. la 3ª ronda de la
 * FA Cup 1889/90 figura el 15/02/1880). Si el año cae fuera de la ventana
 * de la temporada [saison, saison+1], se recalcula (mes >= 9 -> saison;
 * resto -> saison+1) y queda registrada en `correcciones`.
 *
 * Devuelve { partidos:[{fecha, anio, localId, localNombre, visitanteId,
 * visitanteNombre, golesLocal, golesVisitante, etapa, matchId}],
 * sinJugar, correcciones }.
 */
function parseGesamtspielplan(html, saison) {
  const stripLocal = strip;
  const partidos = [];
  const correcciones = [];
  let sinJugar = 0;

  const corregirFecha = (fecha) => {
    const y = Number(fecha.slice(0, 4));
    if (y >= saison && y <= saison + 1) return fecha;
    const mes = Number(fecha.slice(5, 7));
    const yNuevo = mes >= 9 ? saison : saison + 1;
    const corregida = `${yNuevo}${fecha.slice(4)}`;
    correcciones.push(`${fecha} -> ${corregida}`);
    return corregida;
  };

  const tables = [...html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi)].map((m) => m[1]);
  for (const table of tables) {
    let fechaActual = null;
    let etapaActual = null;
    for (const rowM of table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const row = rowM[1];
      const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => stripLocal(c[1]));
      if (cells.length === 0) continue;

      const fechaMatch = cells.join(' ').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
      if (fechaMatch) {
        fechaActual = corregirFecha(
          `${fechaMatch[3]}-${fechaMatch[2].padStart(2, '0')}-${fechaMatch[1].padStart(2, '0')}`,
        );
      }
      const textos = cells.filter(Boolean);
      if (textos.length === 1 && /ronda|final|cuartos|octavos|semifinal|eliminatorias/i.test(textos[0])) {
        etapaActual = textos[0];
      }

      const scoreIdx = cells.findIndex((c) => /^\d+:\d+$/.test(c));
      if (scoreIdx < 0) {
        if (cells.includes('-:-')) sinJugar++;
        continue;
      }
      if (cells[0] && /ronda|final|cuartos|octavos|semifinal|eliminatorias/i.test(cells[0]) && !/\d{4}/.test(cells[0])) {
        etapaActual = cells[0];
      }
      const fecha = fechaActual;
      if (!fecha) continue;

      const equipos = [];
      for (const m of row.matchAll(/href="[^"]*\/verein\/(\d+)[^"]*"[^>]*>([\s\S]*?)<\/a>/g)) {
        const id = Number(m[1]);
        const nombre = stripLocal(m[2]).replace(/^\((\d+)\.\)\s*/, '');
        const previo = equipos.find((e) => e.id === id);
        // El primer enlace de un equipo puede ser solo el escudo (sin
        // texto): se conserva el nombre más largo entre sus enlaces.
        if (!previo) equipos.push({ id, nombre });
        else if (nombre.length > previo.nombre.length) previo.nombre = nombre;
      }
      if (equipos.length < 2) continue;
      const local = equipos[0];
      const visitante = equipos.find((e) => e.id !== local.id);
      if (!visitante) continue;

      const score = cells[scoreIdx].match(/^(\d+):(\d+)$/);
      const matchIdTxt = row.match(/spielbericht\/index\/spielbericht\/(\d+)/)?.[1] ??
        row.match(/spielbericht\/(\d+)/)?.[1] ?? null;
      partidos.push({
        fecha,
        anio: Number(fecha.slice(0, 4)),
        localId: local.id,
        localNombre: local.nombre || `Club ${local.id}`,
        visitanteId: visitante.id,
        visitanteNombre: visitante.nombre || `Club ${visitante.id}`,
        golesLocal: Number(score[1]),
        golesVisitante: Number(score[2]),
        etapa: etapaActual,
        matchId: matchIdTxt != null ? Number(matchIdTxt) : null,
      });
    }
  }
  return { partidos, sinJugar, correcciones };
}

/**
 * Partidos únicos de clubes desde el checkpoint (`cp.torneosClubes`),
 * en orden cronológico, con el formato que consume `calcularMultilateral`
 * (sede local, oficiales, clase 'club').
 */
function canonicalizarClubes(cp) {
  const porClave = new Map();
  const correcciones = [];
  for (const codigo of Object.keys(cp.torneosClubes ?? {}).sort()) {
    const tor = TORNEO_CLUB_POR_CODIGO[codigo];
    if (!tor) continue;
    for (const saison of Object.keys(cp.torneosClubes[codigo]).sort((a, b) => Number(a) - Number(b))) {
      const datos = cp.torneosClubes[codigo][saison] ?? {};
      for (const c of datos.correcciones ?? []) correcciones.push(`${codigo} ${saison}: ${c}`);
      for (const p of datos.partidos ?? []) {
        const clave = `${codigo}|${p.fecha}|${p.localId}|${p.visitanteId}|${p.golesLocal}-${p.golesVisitante}`;
        if (porClave.has(clave)) continue;
        porClave.set(clave, {
          clavePar: clave,
          fecha: p.fecha,
          anio: Number(p.fecha.slice(0, 4)),
          localId: p.localId,
          visitanteId: p.visitanteId,
          golesLocal: p.golesLocal,
          golesVisitante: p.golesVisitante,
          sede: 'local',
          matchId: p.matchId != null ? Number(p.matchId) : null,
          oficial: true,
          torneo: tor.nombre,
          etapa: p.etapa || null,
          detalle: '',
          fuentes: [p.localId, p.visitanteId],
          clase: 'club',
        });
      }
    }
  }
  return {
    partidos: [...porClave.values()].sort(
      (a, b) =>
        (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0) ||
        a.localId - b.localId ||
        a.visitanteId - b.visitanteId,
    ),
    correcciones,
  };
}

function factorGoles(gf, gc) {
  const gd = Math.abs(gf - gc);
  if (gd === 0) return 1;
  return 1 + 0.5 * Math.log2(gd);
}

function clampElo(elo) {
  return Math.max(-5000, Math.min(5000, elo));
}

/** Multiplicador de K según la instancia (ver generate_seleccion_argentina). */
function multiInstancia(etapa) {
  const e = String(etapa ?? '').trim().toLowerCase();
  if (!e) return 1;
  if (/final/.test(e) && !/(octavos|cuartos|semifinal)/.test(e)) return 1.5;
  if (/semifinal/.test(e)) return 1.3;
  if (/cuartos/.test(e)) return 1.2;
  if (/octavos/.test(e)) return 1.1;
  return 1;
}

// ---------------------------------------------------------------------
// Semillas de selecciones (cierre por temporada las amplía con rivales)
// ---------------------------------------------------------------------

// Slugs conocidos de las primeras naciones (TM ignora el slug si el id es
// correcto, pero se conservan para trazabilidad de las URLs scrapeadas).
const SLUG_CONOCIDO = {
  3299: 'england',
  3380: 'schottland',
  3864: 'wales',
  3509: 'irland',
  3437: 'argentinien',
  3449: 'uruguay',
  3439: 'brasilien',
};

// Irlanda (3509) no está en el top 50 de selecciones.json pero es la
// continuidad que TM usa para el equipo de la isla desde 1888.
const EXTRA_SEEDS = [{ id: 3509, nombre: 'Irlanda', confederacion: 'UEFA' }];

function cargarSemillas() {
  const mapa = new Map();
  try {
    const raw = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'public', 'historico', 'selecciones.json'), 'utf8'),
    );
    for (const s of raw.selecciones ?? []) {
      mapa.set(Number(s.id), {
        slug: SLUG_CONOCIDO[Number(s.id)] ?? 'x',
        nombre: String(s.nombre),
        confederacion: String(s.confederacion ?? ''),
      });
    }
  } catch (e) {
    console.warn('selecciones.json ilegible, solo semillas extra:', e.message);
  }
  for (const s of EXTRA_SEEDS) {
    if (!mapa.has(s.id)) {
      mapa.set(s.id, {
        slug: SLUG_CONOCIDO[s.id] ?? 'x',
        nombre: s.nombre,
        confederacion: s.confederacion,
      });
    }
  }
  return mapa;
}

function nombreDe(id, registro, fallback) {
  return registro[String(id)]?.nombre ?? fallback ?? `Selección ${id}`;
}

// ---------------------------------------------------------------------
// Checkpoint
// ---------------------------------------------------------------------

function loadCheckpoint() {
  try {
    if (fs.existsSync(CHECKPOINT_FILE)) {
      const data = JSON.parse(fs.readFileSync(CHECKPOINT_FILE, 'utf8'));
      if (data && data.version === CHECKPOINT_VERSION) {
        data.naciones ??= {};
        data.done ??= {};
        data.detalles ??= {};
        data.torneosClubes ??= {};
        data.clubes ??= {};
        return data;
      }
      console.warn('checkpoint de otra versión, arrancando de cero.');
    }
  } catch (e) {
    console.warn('checkpoint ilegible, arrancando de cero:', e.message);
  }
  return { version: CHECKPOINT_VERSION, naciones: {}, done: {}, detalles: {}, torneosClubes: {}, clubes: {} };
}

function saveCheckpoint(cp) {
  cp.version = CHECKPOINT_VERSION;
  fs.mkdirSync(path.dirname(CHECKPOINT_FILE), { recursive: true });
  fs.writeFileSync(CHECKPOINT_FILE, JSON.stringify(cp, null, 1));
}

// ---------------------------------------------------------------------
// Canonicalización + cálculo multilateral
// ---------------------------------------------------------------------

/**
 * Convierte los grupos por dueño (checkpoint) en partidos únicos
 * {fecha, localId, visitanteId, golesLocal, golesVisitante, sede, torneo,
 *  etapa, detalle, fuentes:[ids que lo reclaman]} ordenados cronológicamente.
 */
/** Selecciones del Reino Unido (British Home Championship, 1884+). */
const IDS_BRITANICAS = new Set([3299, 3380, 3864, 3509]);

/**
 * Nombre a mostrar del torneo: los partidos entre selecciones británicas
 * desde 1884 son el British Home Championship, aunque TM los liste como
 * amistosos. Solo cambia la etiqueta (K20 se conserva en kPorTorneo).
 */
function nombreTorneoMostrado(nombre, idA, idB, fecha) {
  if (
    /amistoso|friendly/i.test(nombre) &&
    IDS_BRITANICAS.has(idA) &&
    IDS_BRITANICAS.has(idB) &&
    fecha >= '1884-01-01'
  ) {
    return 'British Home Championship';
  }
  return nombre;
}

function canonicalizar(cp, desde, hasta) {
  const porClave = new Map();
  const conflictos = [];

  for (let anio = desde; anio <= hasta; anio++) {
    const porNacion = cp.done[String(anio)]?.naciones ?? {};
    for (const ownerIdStr of Object.keys(porNacion).sort((a, b) => Number(a) - Number(b))) {
      const ownerId = Number(ownerIdStr);
      for (const grupo of porNacion[ownerIdStr] ?? []) {
        for (const p of grupo.partidos) {
          if (p.rivalId == null) continue;
          const rivalId = Number(p.rivalId);
          let localId, visitanteId, golesLocal, golesVisitante, sede;
          if (p.condicion === 'H') {
            localId = ownerId; visitanteId = rivalId;
            golesLocal = p.gf; golesVisitante = p.gc; sede = 'local';
          } else if (p.condicion === 'A') {
            localId = rivalId; visitanteId = ownerId;
            golesLocal = p.gc; golesVisitante = p.gf; sede = 'local';
          } else {
            // Neutral: TM publica nominal local:visitante; el dueño figura
            // primero en su página (gf = goles del nominal local).
            localId = ownerId; visitanteId = rivalId;
            golesLocal = p.gf; golesVisitante = p.gc; sede = 'neutral';
          }
          const clave = `${p.fecha}|${localId}|${visitanteId}|${golesLocal}-${golesVisitante}|${grupo.nombre}`;
          const ya = porClave.get(clave);
          if (ya) {
            if (!ya.fuentes.includes(ownerId)) ya.fuentes.push(ownerId);
            if (ya.matchId == null && p.matchId != null) ya.matchId = Number(p.matchId);
            continue;
          }
          // Mismo fecha+par con otro marcador/orientación: conflicto.
          const clavePar = `${p.fecha}|${Math.min(localId, visitanteId)}-${Math.max(localId, visitanteId)}`;
          const previo = [...porClave.values()].find((m) => m.clavePar === clavePar);
          if (previo) {
            conflictos.push({
              fecha: p.fecha,
              par: [previo.localId, previo.visitanteId],
              conservado: `${previo.golesLocal}:${previo.golesVisitante}`,
              descartado: `${golesLocal}:${golesVisitante}`,
              fuenteDescartada: ownerId,
            });
            continue;
          }
          porClave.set(clave, {
            clavePar,
            fecha: p.fecha,
            anio: Number(p.fecha.slice(0, 4)),
            localId, visitanteId, golesLocal, golesVisitante, sede,
            matchId: p.matchId != null ? Number(p.matchId) : null,
            oficial: p.fecha >= FIRST_OFFICIAL_FECHA,
            torneo: nombreTorneoMostrado(grupo.nombre, localId, visitanteId, p.fecha),
            etapa: p.etapa || null,
            detalle: p.detalle || '',
            fuentes: [ownerId],
          });
        }
      }
    }
  }

  return {
    partidos: [...porClave.values()].sort(
      (a, b) =>
        (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0) ||
        a.localId - b.localId ||
        a.visitanteId - b.visitanteId,
    ),
    conflictos,
  };
}

const ronda1 = (n) => Math.round(n * 10) / 10;

/**
 * Recorrido cronológico global desde la base 0 (docs §5.2). Devuelve
 * partidos con ΔELO de ambos lados, acumulados por selección y por año.
 */
function calcularMultilateral(partidosCanonicos) {
  const elos = new Map(); // id -> rating vigente (float sin redondear)
  const eloDe = (id) => elos.get(id) ?? 0;
  const acumulado = new Map(); // id -> resumen global + elo_por_anio + partidos
  const porComp = new Map(); // id -> Map(torneo -> {nombre,k,pj})

  const ficha = (id) => {
    if (!acumulado.has(id)) {
      acumulado.set(id, {
        id, pj: 0, victorias: 0, empates: 0, derrotas: 0, gf: 0, gc: 0,
        eloPorAnio: new Map(), partidos: [],
      });
      porComp.set(id, new Map());
    }
    return acumulado.get(id);
  };

  const partidos = [];
  for (const p of partidosCanonicos) {
    const k = kPorTorneo(p.torneo);
    const multi = multiInstancia(p.etapa);
    const eloLocalAntes = eloDe(p.localId);
    const eloVisitaAntes = eloDe(p.visitanteId);
    // W (S en la fórmula): oficial vale el marcador (1/0.5/0). No oficial
    // (< 1872-11-30) se atenúa hacia el empate: ganador 0.75, perdedor 0.25.
    const esOficial = p.oficial !== false;
    let sLocal;
    if (p.golesLocal === p.golesVisitante) sLocal = 0.5;
    else if (esOficial) sLocal = p.golesLocal > p.golesVisitante ? 1 : 0;
    else sLocal = p.golesLocal > p.golesVisitante ? 0.75 : 0.25;
    const drLocal = eloLocalAntes - eloVisitaAntes + (p.sede === 'neutral' ? 0 : 100);
    const esperadoLocal = 1 / (1 + Math.pow(10, -drLocal / 400));
    const factor = factorGoles(p.golesLocal, p.golesVisitante);
    // Suma cero exacta: el Δ del visitante es el opuesto (el clamp ±5000
    // solo puede romperlo en extremos, que se registra tal cual).
    const deltaLocal = k * multi * factor * (sLocal - esperadoLocal);
    const nuevoLocal = clampElo(eloLocalAntes + deltaLocal);
    const nuevoVisita = clampElo(eloVisitaAntes - deltaLocal);
    elos.set(p.localId, nuevoLocal);
    elos.set(p.visitanteId, nuevoVisita);

    const deltaLocalReal = nuevoLocal - eloLocalAntes;
    const deltaVisitaReal = nuevoVisita - eloVisitaAntes;
    const multiInst = multi;

    partidos.push({
      ...p,
      oficial: esOficial,
      wLocal: sLocal,
      wVisitante: 1 - sLocal,
      k,
      multiInstancia: multiInst,
      deltaEloLocal: ronda1(deltaLocalReal),
      deltaEloVisitante: ronda1(deltaVisitaReal),
      eloLocalAntes: Math.round(eloLocalAntes),
      eloLocalDespues: Math.round(nuevoLocal),
      eloVisitanteAntes: Math.round(eloVisitaAntes),
      eloVisitanteDespues: Math.round(nuevoVisita),
    });

    const lados = [
      { id: p.localId, otroId: p.visitanteId, gf: p.golesLocal, gc: p.golesVisitante, s: sLocal, delta: deltaLocalReal, despues: nuevoLocal, condicion: p.sede === 'neutral' ? 'N' : 'H' },
      { id: p.visitanteId, otroId: p.localId, gf: p.golesVisitante, gc: p.golesLocal, s: 1 - sLocal, delta: deltaVisitaReal, despues: nuevoVisita, condicion: p.sede === 'neutral' ? 'N' : 'A' },
    ];
    for (const lado of lados) {
      const f = ficha(lado.id);
      f.pj++; f.gf += lado.gf; f.gc += lado.gc;
      // El resultado V/E/D sale del marcador, no de W (en no oficiales el
      // ganador tiene W=0.75 pero sigue siendo victoria).
      const res = lado.gf > lado.gc ? 'V' : lado.gf === lado.gc ? 'E' : 'D';
      if (res === 'V') f.victorias++;
      else if (res === 'E') f.empates++;
      else f.derrotas++;
      if (!f.eloPorAnio.has(p.anio)) {
        f.eloPorAnio.set(p.anio, { anio: p.anio, elo: 0, pj: 0, victorias: 0, empates: 0, derrotas: 0, gf: 0, gc: 0 });
      }
      const ya = f.eloPorAnio.get(p.anio);
      ya.pj++; ya.gf += lado.gf; ya.gc += lado.gc;
      if (res === 'V') ya.victorias++;
      else if (res === 'E') ya.empates++;
      else ya.derrotas++;
      ya.elo = Math.round(lado.despues);

      f.partidos.push({
        fecha: p.fecha,
        rivalId: lado.otroId,
        condicion: lado.condicion,
        etapa: p.etapa || null,
        torneo: p.torneo,
        k,
        multiInstancia: multiInst,
        gf: lado.gf,
        gc: lado.gc,
        detalle: p.detalle || '',
        oficial: esOficial,
        w: lado.s,
        resultado: res,
        deltaElo: ronda1(lado.delta),
        eloDespues: Math.round(lado.despues),
      });

      const mapaTor = porComp.get(lado.id);
      if (!mapaTor.has(p.torneo)) mapaTor.set(p.torneo, { nombre: p.torneo, k, pj: 0 });
      mapaTor.get(p.torneo).pj++;
    }
  }

  return { partidos, acumulado, porComp, elos };
}

// ---------------------------------------------------------------------
// Detalle por partido: alineación (`aufstellung`) de Transfermarkt
// ---------------------------------------------------------------------

/** Grupo de posición según la clase `bg_*` de la fila (respaldo del title). */
const BG_POSICION = {
  Torwart: 'Portero',
  Abwehr: 'Defensa',
  Mittelfeld: 'Mediocampista',
  Sturm: 'Delantero',
};

function claveDetalle(p) {
  return `${p.fecha}|${p.localId}|${p.visitanteId}`;
}

/**
 * Parsea la página `/x/aufstellung/spielbericht/{matchId}`: cajas
 * "Formación inicial" (titulares) y "Banquillo" (suplentes) por equipo.
 * Devuelve [{teamId, nombre, titulares:[...], suplentes:[...]}] con
 * {tmId, nombre, posicion, dorsal, capitan, foto} por jugador.
 */
function parseAufstellung(html) {
  const headlines = [...html.matchAll(/<h2[^>]*class="content-box-headline[^>]*>([\s\S]*?)<\/h2>/g)];
  const equipos = new Map();
  const entrada = (teamId, nombre) => {
    if (!equipos.has(teamId)) {
      equipos.set(teamId, { teamId, nombre, titulares: [], suplentes: [] });
    }
    return equipos.get(teamId);
  };

  headlines.forEach((m, idx) => {
    const titulo = strip(m[1]);
    const esTitulares = /formaci[oó]n inicial/i.test(titulo);
    const esBanquillo = /banquillo/i.test(titulo);
    if (!esTitulares && !esBanquillo) return;
    const desde = m.index;
    const hasta = headlines[idx + 1]?.index ?? html.length;
    const seg = html.slice(desde, hasta);
    const teamIdTxt =
      seg.slice(0, 1200).match(/startseite\/verein\/(\d+)/)?.[1] ??
      seg.slice(0, 1200).match(/verein\/(\d+)/)?.[1];
    if (!teamIdTxt) return;
    const teamId = Number(teamIdTxt);
    const nombre =
      seg.slice(0, 1200).match(/<img[^>]+title="([^"]+)"/)?.[1] ?? `Selección ${teamId}`;
    const eq = entrada(teamId, nombre);
    const destino = esTitulares ? eq.titulares : eq.suplentes;

    for (const rowM of seg.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const row = rowM[1];
      const link = row.match(/href="([^"]*\/profil\/spieler\/(\d+)[^"]*)"/);
      if (!link) continue;
      const nombreJug =
        row.match(/class="wichtig"[^>]*>([^<]+)</)?.[1]?.trim() ??
        row.match(/<img[^>]+alt="([^"]+)"/)?.[1] ??
        '';
      if (!nombreJug) continue;
      const bgM = row.match(/<td[^>]*class="[^"]*bg_(\w+)[^"]*"[^>]*title="([^"]*)"/);
      const posicion = bgM?.[2]?.trim() || BG_POSICION[bgM?.[1]] || null;
      const dorsalTxt = row.match(/rn_nummer">\s*(\d+)\s*</)?.[1] ?? null;
      const fotoTxt =
        row.match(/<img[^>]+src="(https:\/\/[^"]*portrait[^"]*)"/)?.[1] ?? null;
      destino.push({
        tmId: Number(link[2]),
        nombre: nombreJug,
        posicion: posicion || null,
        dorsal: dorsalTxt != null ? Number(dorsalTxt) : null,
        capitan: /Capit[aá]n de equipo/.test(row),
        foto: fotoTxt && !fotoTxt.includes('default.jpg') ? fotoTxt : null,
      });
    }
  });

  return [...equipos.values()];
}

/**
 * Baja la `aufstellung` de cada partido canónico que todavía no tenga
 * detalle guardado en el checkpoint (`cp.detalles[clave]`, clave =
 * fecha|localId|visitanteId). El matchId sale del spielplan; si el
 * checkpoint viejo no lo trae, se resuelve re-fetchando la página del
 * local de esa temporada (cacheado por local+año en esta corrida).
 */
async function descargarDetalles(cp, partidosCanonicos) {
  cp.detalles ??= {};
  const cacheSpielplan = new Map();

  async function matchIdDesdeSpielplan(match) {
    const key = `${match.localId}|${match.anio}`;
    if (!cacheSpielplan.has(key)) {
      const datos = cp.naciones[String(match.localId)] ?? { slug: 'x' };
      const url = `${BASE}/${datos.slug ?? 'x'}/spielplan/verein/${match.localId}/saison_id/${match.anio}`;
      const html = await fetchHtml(url);
      cacheSpielplan.set(key, parseSpielplan(html));
    }
    for (const grupo of cacheSpielplan.get(key)) {
      for (const p of grupo.partidos) {
        if (p.fecha === match.fecha && Number(p.rivalId) === match.visitanteId && p.matchId != null) {
          return Number(p.matchId);
        }
      }
    }
    return null;
  }

  console.log(`\nAlineaciones (aufstellung) para ${partidosCanonicos.length} partidos…`);
  for (const match of partidosCanonicos) {
    const clave = claveDetalle(match);
    const previo = cp.detalles[clave];
    if (previo?.estado === 'ok' || previo?.estado === 'sin-alineacion') continue;
    try {
      let matchId = match.matchId ?? previo?.matchId ?? null;
      if (matchId == null) {
        await delay();
        matchId = await matchIdDesdeSpielplan(match);
      }
      if (matchId == null) {
        cp.detalles[clave] = { matchId: null, estado: 'sin-match' };
        saveCheckpoint(cp);
        console.warn(`  detalle ${clave}: sin matchId en el spielplan, salteando`);
        continue;
      }
      await delay();
      const html = await fetchHtml(`${BASE}/x/aufstellung/spielbericht/${matchId}`);
      const equipos = parseAufstellung(html);
      const deEquipo = (teamId) => equipos.find((e) => e.teamId === teamId);
      const conRol = (lista, rol) => (lista ?? []).map((j) => ({ ...j, rol }));
      const locE = deEquipo(match.localId);
      const visE = deEquipo(match.visitanteId);
      const alineaciones = {
        local: [...conRol(locE?.titulares, 'titular'), ...conRol(locE?.suplentes, 'suplente')],
        visitante: [
          ...conRol(visE?.titulares, 'titular'),
          ...conRol(visE?.suplentes, 'suplente'),
        ],
      };
      const ok = alineaciones.local.length > 0 || alineaciones.visitante.length > 0;
      cp.detalles[clave] = {
        matchId,
        estado: ok ? 'ok' : 'sin-alineacion',
        alineaciones: ok ? alineaciones : null,
      };
      saveCheckpoint(cp);
      console.log(
        `  detalle ${clave} (match ${matchId}): ${alineaciones.local.length} vs ${alineaciones.visitante.length} jugadores`,
      );
    } catch (e) {
      if (e instanceof BlockedError) {
        saveCheckpoint(cp);
        console.error(`\nDETENIDO por bloqueo en detalle ${clave}: ${e.message}`);
        console.error('Checkpoint guardado. Reejecutar con --alineaciones para reanudar.');
        process.exit(2);
      }
      console.warn(`  detalle ${clave}: error (${e.message}), queda para reintento`);
      cp.detalles[clave] = { ...(previo ?? {}), estado: 'error' };
      saveCheckpoint(cp);
    }
  }
}

// ---------------------------------------------------------------------
// Escritura de salidas
// ---------------------------------------------------------------------

function escribirSalidas(cp, desde, hasta, calculado, conflictos, calculadoClubes = null, correccionesClubes = []) {
  const { partidos, acumulado, porComp } = calculado;
  const partidosClubes = calculadoClubes?.partidos ?? [];
  const registro = cp.naciones;
  const nombreClub = (id) => cp.clubes?.[String(id)]?.nombre ?? nombreDe(id, registro);
  const nombreEquipo = (id, clase) => (clase === 'club' ? nombreClub(id) : nombreDe(id, registro));
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // {anio}.json solo por años CON partidos dentro del rango (un año
  // scrapeado sin partidos — ej. 1870-1871 — queda en checkpoints, no
  // genera archivo vacío en la app). Unión selecciones + clubes.
  const aniosSet = new Set();
  for (const p of [...partidos, ...partidosClubes]) {
    if (p.anio >= desde && p.anio <= hasta) aniosSet.add(p.anio);
  }
  const aniosConPartidos = [...aniosSet].sort((a, b) => a - b);
  const desdeSalida = aniosConPartidos.length ? aniosConPartidos[0] : desde;
  const resumenAnios = [];
  for (const anio of aniosConPartidos) {
    const delAnio = partidos.filter((p) => p.anio === anio);
    const delAnioClub = partidosClubes.filter((p) => p.anio === anio);
    const todosDelAnio = [...delAnio, ...delAnioClub].sort(
      (a, b) =>
        (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0) ||
        String(a.torneo).localeCompare(String(b.torneo), 'es'),
    );
    const idsEnAnio = new Set();
    delAnio.forEach((p) => { idsEnAnio.add(p.localId); idsEnAnio.add(p.visitanteId); });
    const seleccionesAnio = [...idsEnAnio]
      .map((id) => {
        const f = acumulado.get(id);
        const ya = f?.eloPorAnio.get(anio);
        return {
          id,
          nombre: nombreDe(id, registro),
          eloCierre: ya?.elo ?? 0,
          victorias: ya?.victorias ?? 0,
          empates: ya?.empates ?? 0,
          derrotas: ya?.derrotas ?? 0,
          pj: ya?.pj ?? 0,
          gf: ya?.gf ?? 0,
          gc: ya?.gc ?? 0,
        };
      })
      .sort((a, b) => b.eloCierre - a.eloCierre || a.nombre.localeCompare(b.nombre, 'es'));

    const idsClubEnAnio = new Set();
    delAnioClub.forEach((p) => { idsClubEnAnio.add(p.localId); idsClubEnAnio.add(p.visitanteId); });
    const clubesAnio = calculadoClubes
      ? [...idsClubEnAnio]
          .map((id) => {
            const f = calculadoClubes.acumulado.get(id);
            const ya = f?.eloPorAnio.get(anio);
            return {
              id,
              nombre: nombreClub(id),
              eloCierre: ya?.elo ?? 0,
              victorias: ya?.victorias ?? 0,
              empates: ya?.empates ?? 0,
              derrotas: ya?.derrotas ?? 0,
              pj: ya?.pj ?? 0,
              gf: ya?.gf ?? 0,
              gc: ya?.gc ?? 0,
            };
          })
          .sort((a, b) => b.eloCierre - a.eloCierre || a.nombre.localeCompare(b.nombre, 'es'))
      : [];

    // Alineaciones guardadas (aufstellung) + jugadores agregados del año.
    const detalleDe = (p) => cp.detalles?.[claveDetalle(p)] ?? null;
    const jugadoresMap = new Map();
    for (const p of todosDelAnio) {
      const det = detalleDe(p);
      if (!det?.alineaciones) continue;
      for (const [lado, selId] of [
        ['local', p.localId],
        ['visitante', p.visitanteId],
      ]) {
        for (const j of det.alineaciones[lado] ?? []) {
          const k = `${j.tmId ?? j.nombre}|${selId}`;
          if (!jugadoresMap.has(k)) {
            jugadoresMap.set(k, {
              tmId: j.tmId ?? null,
              nombre: j.nombre,
              posicion: j.posicion ?? null,
              dorsal: j.dorsal ?? null,
              capitan: Boolean(j.capitan),
              foto: j.foto ?? null,
              seleccionId: selId,
              seleccionNombre: nombreEquipo(selId, p.clase),
              equipoId: selId,
              equipoNombre: nombreEquipo(selId, p.clase),
              clase: p.clase === 'club' ? 'club' : 'seleccion',
              partidos: 0,
              titularidades: 0,
              suplencias: 0,
              goles: 0,
              amarillas: 0,
              rojas: 0,
            });
          }
          const agg = jugadoresMap.get(k);
          agg.partidos++;
          if (j.rol === 'suplente') agg.suplencias++;
          else agg.titularidades++;
          agg.goles += Number(j.goles ?? 0);
          agg.amarillas += Number(j.amarillas ?? 0);
          agg.rojas += Number(j.rojas ?? 0);
        }
      }
    }
    const jugadoresAnio = [...jugadoresMap.values()].sort(
      (a, b) => b.partidos - a.partidos || a.nombre.localeCompare(b.nombre, 'es'),
    );

    const out = {
      anio,
      sistemaElo: ELO_VERSION,
      partidos: todosDelAnio.map((p) => ({
        fecha: p.fecha,
        clase: p.clase === 'club' ? 'club' : 'seleccion',
        local: { id: p.localId, nombre: nombreEquipo(p.localId, p.clase) },
        visitante: { id: p.visitanteId, nombre: nombreEquipo(p.visitanteId, p.clase) },
        golesLocal: p.golesLocal,
        golesVisitante: p.golesVisitante,
        sede: p.sede,
        oficial: p.oficial !== false,
        wLocal: p.wLocal,
        wVisitante: p.wVisitante,
        condicionLocal: p.sede === 'neutral' ? 'N' : 'H',
        condicionVisitante: p.sede === 'neutral' ? 'N' : 'A',
        torneo: p.torneo,
        etapa: p.etapa || null,
        detalle: p.detalle || '',
        k: p.k,
        multiInstancia: p.multiInstancia,
        deltaEloLocal: p.deltaEloLocal,
        deltaEloVisitante: p.deltaEloVisitante,
        eloLocalAntes: p.eloLocalAntes,
        eloLocalDespues: p.eloLocalDespues,
        eloVisitanteAntes: p.eloVisitanteAntes,
        eloVisitanteDespues: p.eloVisitanteDespues,
        fuentes: p.fuentes,
        matchId: p.matchId ?? null,
        alineaciones: detalleDe(p)?.alineaciones ?? null,
      })),
      selecciones: seleccionesAnio,
      clubes: clubesAnio,
      jugadores: jugadoresAnio,
    };
    fs.writeFileSync(path.join(OUT_DIR, `${anio}.json`), JSON.stringify(out, null, 2) + '\n');
    resumenAnios.push({
      anio,
      partidos: todosDelAnio.length,
      selecciones: seleccionesAnio.length,
      clubes: clubesAnio.length,
      jugadores: jugadoresAnio.length,
      torneos: [...new Set(todosDelAnio.map((p) => p.torneo))].sort(),
      estado: 'procesado',
    });
    console.log(
      `  ${anio}: ${todosDelAnio.length} partidos (${delAnio.length} selecciones, ${delAnioClub.length} clubes), ${seleccionesAnio.length} selecciones, ${clubesAnio.length} clubes`,
    );
  }

  // selecciones_global.json: serie por selección (formato selecciones_elo).
  const seleccionesGlobal = [...acumulado.values()]
    .sort((a, b) => a.id - b.id)
    .map((f) => {
      const eloPorAnio = [...f.eloPorAnio.values()].sort((a, b) => a.anio - b.anio);
      return {
        seleccionId: f.id,
        nombre: nombreDe(f.id, registro),
        confederacion: registro[String(f.id)]?.confederacion ?? '',
        escudo: `https://img.a.transfermarkt.technology/wappen/big/${f.id}.png?lm=1`,
        fuente: `Transfermarkt spielplan, global multilateral ${ELO_VERSION} desde ${desdeSalida} (suma cero, rival con rating real)`,
        elo_actual: eloPorAnio.length ? eloPorAnio[eloPorAnio.length - 1].elo : 0,
        primer_anio: eloPorAnio.length ? eloPorAnio[0].anio : null,
        ultimo_anio: eloPorAnio.length ? eloPorAnio[eloPorAnio.length - 1].anio : null,
        ultimo_anio_procesado: hasta,
        resumen: {
          pj: f.pj, victorias: f.victorias, empates: f.empates,
          derrotas: f.derrotas, gf: f.gf, gc: f.gc,
        },
        elo_por_anio: eloPorAnio,
        por_competencia: [...porComp.get(f.id).values()].sort((a, b) => b.pj - a.pj),
        partidos: f.partidos.map((p) => ({
          ...p,
          rival: nombreDe(p.rivalId, registro, p.rival),
        })),
      };
    });
  fs.writeFileSync(
    path.join(OUT_DIR, 'selecciones_global.json'),
    JSON.stringify({ sistemaElo: ELO_VERSION, desde: desdeSalida, hasta, selecciones: seleccionesGlobal }, null, 2) + '\n',
  );

  // clubes_global.json: serie por club (formato equivalente al de
  // selecciones, pool separado). Solo si hay torneos de clubes cargados.
  if (calculadoClubes && partidosClubes.length > 0) {
    const clubesGlobal = [...calculadoClubes.acumulado.values()]
      .sort((a, b) => a.id - b.id)
      .map((f) => {
        const eloPorAnio = [...f.eloPorAnio.values()].sort((a, b) => a.anio - b.anio);
        return {
          clubId: f.id,
          nombre: nombreClub(f.id),
          fuente: `Transfermarkt gesamtspielplan, multilateral de clubes ${ELO_VERSION} (suma cero, K30 torneos oficiales + instancia)`,
          elo_actual: eloPorAnio.length ? eloPorAnio[eloPorAnio.length - 1].elo : 0,
          primer_anio: eloPorAnio.length ? eloPorAnio[0].anio : null,
          ultimo_anio: eloPorAnio.length ? eloPorAnio[eloPorAnio.length - 1].anio : null,
          ultimo_anio_procesado: hasta,
          resumen: {
            pj: f.pj, victorias: f.victorias, empates: f.empates,
            derrotas: f.derrotas, gf: f.gf, gc: f.gc,
          },
          elo_por_anio: eloPorAnio,
          por_competencia: [...calculadoClubes.porComp.get(f.id).values()].sort((a, b) => b.pj - a.pj),
          partidos: f.partidos.map((p) => ({
            ...p,
            rival: nombreClub(p.rivalId),
          })),
        };
      });
    fs.writeFileSync(
      path.join(OUT_DIR, 'clubes_global.json'),
      JSON.stringify({ sistemaElo: ELO_VERSION, desde: desdeSalida, hasta, clubes: clubesGlobal }, null, 2) + '\n',
    );
  }

  // index.json: estado para la pestaña Base de Datos.
  const aniosCheckpoint = Object.keys(cp.done)
    .map(Number)
    .filter((a) => a >= desde && a <= hasta)
    .sort((a, b) => a - b);
  // Huecos entre el primer año del checkpoint y `hasta` que nunca se
  // scrapearon (ej. 1873-1887): la cadena los necesita; al cargarlos hay
  // que recalcular todo desde el primer partido.
  const primerAnioCp = Object.keys(cp.done).map(Number).filter(Number.isFinite).sort((a, b) => a - b)[0];
  const huecos = [];
  if (primerAnioCp != null) {
    for (let a = primerAnioCp; a <= hasta; a++) {
      if (!cp.done[String(a)]) huecos.push(a);
    }
  }
  const notas = [
    'El primer partido oficial fue Escocia 0-0 Inglaterra (30/11/1872, Hamilton Crescent, Glasgow), bajo reglas de la Football Association de 1863 —no Sheffield—: K20 amistoso, localía +100 para Escocia, sin penalización por código de juego.',
    'Partidos anteriores al primer oficial que TM publique se marcan oficial:false y aplican W atenuado: ganador 0.75, perdedor 0.25, empate 0.5/0.5.',
    'TM lista 1872 y 1888-1890 como "Partidos amistosos" (K20), sin instancia; las alineaciones salen de la pagina de formacion (aufstellung) de TM cuando existe y alimentan la pestana Jugadores de ese ano. Los cruces entre Inglaterra, Escocia, Gales e Irlanda desde 1884 son el British Home Championship: se rotulan con ese nombre pero conservan K20 para no alterar la serie de selecciones.',
    'Torneos de clubes (FA Cup, SFA Cup, First Division): multilateral propio suma cero con K30 e instancia, clase club en los partidos; no mezclan con el ELO de selecciones. Las fechas de TM fuera de la ventana de la temporada se corrigen y quedan en correcciones (ej. FA Cup 1889/90: 15/02/1880 -> 15/02/1890). La Football Alliance no existe en TM y no se carga.',
    'El orden cronológico sale de las fechas publicadas por TM; si TM corrige una fecha, recalcular con --recalcular.',
    'El ELO de cada selección en selecciones_global.json es al cierre del último año procesado, no el actual de hoy.',
  ];
  if (huecos.length > 0) {
    notas.push(`Hueco sin procesar ${huecos[0]}-${huecos[huecos.length - 1]}: el ELO posterior se recomputará desde el primer partido cuando se carguen.`);
  }
  const index = {
    version: 1,
    sistemaElo: ELO_VERSION,
    descripcion: `ELO multilateral suma cero desde ${desdeSalida}: orden cronológico global, rival con rating real en cada partido, base 0, clamp ±5000.`,
    desde: desdeSalida,
    hasta,
    aniosSinProcesar: huecos,
    ultimoAnioProcesado: aniosCheckpoint.length ? Math.max(...aniosCheckpoint) : null,
    sincronizando: false,
    checkpoints: Object.fromEntries(
      aniosCheckpoint.map((a) => [
        String(a),
        {
          estado: 'procesado',
          seleccionesScrapeadas: Object.keys(cp.done[String(a)]?.naciones ?? {}).length,
        },
      ]),
    ),
    anios: resumenAnios,
    conflictos,
    correcciones: correccionesClubes,
    torneosClubes: Object.fromEntries(
      TORNEOS_CLUBES.map((t) => [
        t.codigo,
        {
          nombre: t.nombre,
          temporadas: Object.keys(cp.torneosClubes?.[t.codigo] ?? {}).map(Number).sort((a, b) => a - b),
          partidos: partidosClubes.filter((p) => p.torneo === t.nombre).length,
        },
      ]),
    ),
    notas,
    generadoEn: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(OUT_DIR, 'index.json'), JSON.stringify(index, null, 2) + '\n');
  console.log(`\nEscrito ${OUT_DIR} hasta ${hasta}: ${partidos.length} partidos de selecciones, ${partidosClubes.length} de clubes, ${acumulado.size} selecciones`);
}

// ---------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------

function parseArgs() {
  const args = process.argv.slice(2);
  const out = { from: 1872, to: null, recalcular: false, seedIds: null, alineaciones: false, clubes: false };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--from') out.from = parseInt(args[++i], 10);
    else if (args[i] === '--to') out.to = parseInt(args[++i], 10);
    else if (args[i] === '--recalcular') out.recalcular = true;
    else if (args[i] === '--alineaciones') out.alineaciones = true;
    else if (args[i] === '--clubes') out.clubes = true;
    else if (args[i] === '--seed-ids') {
      out.seedIds = new Set(
        String(args[++i]).split(',').map((s) => parseInt(s.trim(), 10)).filter(Number.isFinite),
      );
    }
  }
  out.to ??= out.from;
  return out;
}

async function main() {
  const { from, to, recalcular, seedIds, alineaciones, clubes: clubesFlag } = parseArgs();
  if (!Number.isFinite(from) || !Number.isFinite(to) || from < 1870 || to < from) {
    console.error('Rango inválido: usar --from 1870 --to AAAA (>=1870).');
    process.exit(1);
  }
  const cp = loadCheckpoint();
  const semillas = cargarSemillas();
  for (const [id, datos] of semillas) {
    cp.naciones[String(id)] ??= datos;
  }
  // Si el checkpoint trae años anteriores al pedido, el multilateral igual
  // arranca desde el primero disponible (regla: nunca hacia atrás).
  const aniosEnCp = Object.keys(cp.done).map(Number).filter(Number.isFinite);
  const desdeCalculo = Math.min(from, ...(aniosEnCp.length ? aniosEnCp : [from]));
  console.log(`Base de Datos global ${ELO_VERSION} ${from}–${to} (cálculo desde ${desdeCalculo}). Temporadas en checkpoint: ${aniosEnCp.length}`);

  if (!recalcular) {
    for (let anio = from; anio <= to; anio++) {
      cp.done[String(anio)] ??= { naciones: {} };
      const porNacion = cp.done[String(anio)].naciones;
      // Cola de cierre: semillas + rivales descubiertos en la misma temporada.
      // `--seed-ids` limita la cola inicial (útil en 1870-1872: solo ENG/SCO).
      const cola = [...semillas.keys()]
        .filter((id) => !seedIds || seedIds.has(id))
        .sort((a, b) => a - b);
      const enCola = new Set(cola);
      const hechas = new Set(Object.keys(porNacion).map(Number));

      for (let idx = 0; idx < cola.length; idx++) {
        const id = cola[idx];
        if (hechas.has(id)) continue;
        const datos = cp.naciones[String(id)] ?? { slug: 'x' };
        const url = `${BASE}/${datos.slug ?? 'x'}/spielplan/verein/${id}/saison_id/${anio}`;
        let html;
        try {
          html = await fetchHtml(url);
        } catch (e) {
          if (e instanceof BlockedError) {
            saveCheckpoint(cp);
            console.error(`\nDETENIDO por bloqueo en ${anio} (selección ${id}): ${e.message}`);
            console.error('Checkpoint guardado. Reejecutar para reanudar.');
            process.exit(2);
          }
          console.warn(`  ${anio} sel ${id}: error (${e.message}), reintento en 12 s...`);
          await sleep(12000);
          try {
            html = await fetchHtml(url);
          } catch (e2) {
            if (e2 instanceof BlockedError) {
              saveCheckpoint(cp);
              console.error(`\nDETENIDO por bloqueo en ${anio} (selección ${id}): ${e2.message}`);
              process.exit(2);
            }
            console.warn(`  ${anio} sel ${id}: sin datos tras reintento (${e2.message}), salteando.`);
            porNacion[String(id)] = [];
            hechas.add(id);
            saveCheckpoint(cp);
            await delay();
            continue;
          }
        }

        const grupos = parseSpielplan(html);
        porNacion[String(id)] = grupos;
        // Registrar al dueño si era un rival descubierto sin nombre previo.
        cp.naciones[String(id)] ??= {
          slug: datos.slug ?? 'x',
          nombre: nombreDe(id, cp.naciones),
          confederacion: '',
        };
        // Descubrir rivales nuevos para cerrar la temporada.
        for (const grupo of grupos) {
          for (const p of grupo.partidos) {
            if (p.rivalId == null) continue;
            const rid = Number(p.rivalId);
            if (!cp.naciones[String(rid)]) {
              cp.naciones[String(rid)] = {
                slug: p.rivalSlug ?? 'x',
                nombre: semillas.get(rid)?.nombre ?? p.rival,
                confederacion: semillas.get(rid)?.confederacion ?? '',
              };
            }
            if (!enCola.has(rid)) {
              enCola.add(rid);
              cola.push(rid);
            }
          }
        }
        hechas.add(id);
        saveCheckpoint(cp);
        const nPartidos = grupos.reduce((n, g) => n + g.partidos.length, 0);
        console.log(`  ${anio} sel ${id} (${cp.naciones[String(id)].nombre}): ${grupos.map((g) => `${g.nombre} (${g.partidos.length})`).join(', ') || 'sin partidos'} — ${nPartidos} fila(s)`);
        await delay();
      }
      console.log(`  ${anio}: cierre con ${hechas.size} selecciones`);
    }
  }

  // Torneos oficiales de clubes (gesamtspielplan): temporadas
  // [from-1, to-1] recortadas por el inicio de cada competición. Una
  // temporada cruza el cambio de año, así que el año calendario `to`
  // queda completo con la saison `to-1` (finales en `to`). Combinable
  // con --recalcular: sin el flag no se scrapea, pero lo ya guardado en
  // el checkpoint se calcula igual más abajo.
  if (clubesFlag) {
    cp.torneosClubes ??= {};
    cp.clubes ??= {};
    for (const tor of TORNEOS_CLUBES) {
      const desdeSaison = Math.max(tor.desdeSaison, from - 1);
      for (let saison = desdeSaison; saison <= to - 1; saison++) {
        cp.torneosClubes[tor.codigo] ??= {};
        if (cp.torneosClubes[tor.codigo][String(saison)]) continue;
        const url = `${BASE}/${tor.slug}/gesamtspielplan/${tor.tipo}/${tor.codigo}/saison_id/${saison}`;
        const intentar = async () => {
          const html = await fetchHtml(url);
          return parseGesamtspielplan(html, saison);
        };
        let datos;
        try {
          datos = await intentar();
        } catch (e) {
          if (e instanceof BlockedError) {
            saveCheckpoint(cp);
            console.error(`\nDETENIDO por bloqueo en ${tor.codigo} saison ${saison}: ${e.message}`);
            console.error('Checkpoint guardado. Reejecutar con --clubes para reanudar.');
            process.exit(2);
          }
          console.warn(`  ${tor.codigo} ${saison}: error (${e.message}), reintento en 12 s...`);
          await sleep(12000);
          try {
            datos = await intentar();
          } catch (e2) {
            if (e2 instanceof BlockedError) {
              saveCheckpoint(cp);
              console.error(`\nDETENIDO por bloqueo en ${tor.codigo} saison ${saison}: ${e2.message}`);
              process.exit(2);
            }
            console.warn(`  ${tor.codigo} ${saison}: sin datos tras reintento (${e2.message}), salteando.`);
            datos = { partidos: [], sinJugar: 0, correcciones: [], error: e2.message };
          }
        }
        cp.torneosClubes[tor.codigo][String(saison)] = datos;
        for (const p of datos.partidos) {
          cp.clubes[String(p.localId)] ??= { nombre: p.localNombre };
          cp.clubes[String(p.visitanteId)] ??= { nombre: p.visitanteNombre };
        }
        saveCheckpoint(cp);
        console.log(
          `  ${tor.codigo} ${saison}/${saison + 1}: ${datos.partidos.length} partidos jugados, ${datos.sinJugar} sin jugar, ${datos.correcciones.length} fecha(s) corregida(s)`,
        );
        await delay();
      }
    }
  }

  // Alineaciones (aufstellung) de todos los partidos canónicos del
  // checkpoint: se puede pedir solo, junto al scrapeo o con --recalcular.
  if (alineaciones) {
    const previos = [
      ...canonicalizar(cp, desdeCalculo, to).partidos,
      ...canonicalizarClubes(cp).partidos,
    ];
    await descargarDetalles(cp, previos);
    saveCheckpoint(cp);
  }

  const { partidos, conflictos } = canonicalizar(cp, desdeCalculo, to);
  if (conflictos.length > 0) {
    console.warn(`\n${conflictos.length} conflicto(s) fecha+par:`, JSON.stringify(conflictos, null, 1));
  }
  const calculado = calcularMultilateral(partidos);
  // Pool separado de clubes: mismo multilateral suma cero, sin cruzar con
  // selecciones (nunca juegan entre sí; así los ratings vigentes no cambian).
  const { partidos: partidosClubesCanon, correcciones: correccionesClubes } = canonicalizarClubes(cp);
  const calculadoClubes = partidosClubesCanon.length > 0 ? calcularMultilateral(partidosClubesCanon) : null;
  if (correccionesClubes.length > 0) {
    console.warn(`\n${correccionesClubes.length} fecha(s) de clubes corregida(s) por ventana de temporada:`);
    for (const c of correccionesClubes) console.warn(`  ${c}`);
  }
  // La salida cubre el rango pedido; el cálculo corrió desde desdeCalculo.
  escribirSalidas(cp, from, to, calculado, conflictos, calculadoClubes, correccionesClubes);
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = {
  parseSpielplan,
  parseGesamtspielplan,
  kPorTorneo,
  multiInstancia,
  canonicalizar,
  canonicalizarClubes,
  calcularMultilateral,
  nombreTorneoMostrado,
};
