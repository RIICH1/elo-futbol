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
 * Carga masiva 1871–1899 (selecciones + clubes). `--clubes` scrapea además
 * los torneos oficiales de clubes con página `gesamtspielplan` en TM:
 * FA Cup (FAC, desde 1871), Scottish Cup (SFA, desde 1873), Welsh Cup
 * (WALE, desde 1877), Irish Cup (NIRC, desde 1880), Football League First
 * Division (EFD1, desde 1888) y Scottish Football League (SC1, desde 1890).
 * Verificado 2026-12-16: WALE/NIRC no devuelven datos pre-1900 en TM (la
 * página cae a la temporada actual) — quedan como SIN REGISTRO en TM vía la
 * guarda de fechas de `parseGesamtspielplan`. La Football Alliance (1889–92)
 * tampoco existe en TM: se carga con `--extras` desde todor66 (validada
 * contra RSSSF) y la Welsh Cup se completa con `--extras` desde RSSSF
 * (wal{AAAA}.html). Sus temporadas (saison_id) van de `from-1` a `to-1`
 * porque una temporada cruza el cambio de año (semis/final caen en el año
 * calendario siguiente). Los clubes corren su PROPIO multilateral suma
 * cero en paralelo (nunca juegan contra selecciones, así que los pools no
 * se mezclan ni se pisan ratings) y salen en los mismos `{anio}.json` con
 * `clase:'club'` + lista `clubes` de ELO al cierre, además de
 * `clubes_global.json`. Sin `--clubes` no se scrapea nada nuevo, pero el
 * cálculo de clubes ya presente en el checkpoint se sigue emitiendo.
 * `--solo-comp FAC,SFA` limita el scrapeo de clubes a esos códigos.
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
 * Reglas ELO (base idéntica a generate_seleccion_argentina.cjs, docs §1-2,
 * con los ajustes v2.0 pedidos para esta carga):
 *   K por torneo (Mundial 60, continental 50, eliminatorias 40, otros 30,
 *   amistosos 20) × instancia (final 1.5, semi 1.3, cuartos 1.2, octavos
 *   1.1, grupos 1.0) × factor de goles (1 + 0.5·log2(min(gd, 4)) — tope en
 *   gd=4, factor máximo ×2.0) × (S − E).
 *   Localía +100 en `dr` del local (−100 del visitante); sede neutral sin
 *   ajuste. Penales (detalle `pen.`): ganador W=0.75, perdedor 0.25.
 *   Prórroga (detalle `pró.`): ganador W=0.85, perdedor 0.15. El marcador
 *   publicado por TM sigue siendo el que manda en goles V/E/D y en el
 *   factor de goles. (La serie individual ARG/URU conserva su fórmula sin
 *   tope ni atenuación; el global multilateral es la fuente del ranking.)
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
  if (/fa cup|sfa cup|welsh cup|irish cup|first division|scottish football league|football alliance/.test(n)) return 30;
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
 * - FAC (FA Cup): gesamtspielplan desde 1871/72 (15 jugados en la primera
 *   edición; con la corrección hora-vs-marcador: ej. Barnes 2-0 Civil
 *   Service, no 10-12 — "10:12" era la hora de inicio).
 * - SFA (SFA Cup): desde 1873/74 (16 jugados la primera edición).
 * - WALE (Welsh Cup): la página existe pero TM NO tiene datos pre-1900
 *   (saison 1877 cae a la temporada actual; ver guarda de fechas). Se
 *   intenta igual y queda SIN REGISTRO EN TM; la carga real viene de
 *   `--extras` (RSSSF).
 * - NIRC (Irish Cup): idem — TM sin datos pre-1900 y sin fuente completa
 *   con fechas en RSSSF/Wikipedia: SIN REGISTRO (ver `sinRegistro`).
 * - EFD1 (First Division -91/92): la Football League desde 1888/89.
 * - SC1 (Scottish Premiership): TM la usa para la Scottish Football League
 *   desde 1890/91 (91 jugados: 90 de liga + playoff Dumbarton-Rangers).
 * La Football Alliance (1889-92) NO está en TM: va por `--extras` (todor66).
 * `desdeSaison` = primera saison_id a scrapear si el rango pedido la cubre.
 */
const TORNEOS_CLUBES = [
  { codigo: 'FAC', tipo: 'pokalwettbewerb', slug: 'fa-cup', nombre: 'FA Cup', desdeSaison: 1871 },
  { codigo: 'SFA', tipo: 'pokalwettbewerb', slug: 'sfa-cup', nombre: 'SFA Cup', desdeSaison: 1873 },
  { codigo: 'WALE', tipo: 'pokalwettbewerb', slug: 'welsh-cup', nombre: 'Welsh Cup', desdeSaison: 1877 },
  { codigo: 'NIRC', tipo: 'pokalwettbewerb', slug: 'irish-cup', nombre: 'Irish Cup', desdeSaison: 1880 },
  { codigo: 'EFD1', tipo: 'wettbewerb', slug: 'premier-league', nombre: 'First Division (- 91/92)', desdeSaison: 1888 },
  { codigo: 'SC1', tipo: 'wettbewerb', slug: 'scottish-premiership', nombre: 'Scottish Football League', desdeSaison: 1890 },
  // Verificación mundial 1871–1899 en TM (2026-12-16): estas competiciones
  // existen en TM pero su gesamtspielplan NO tiene partidos pre-1900 (la
  // página cae a la temporada actual o viene vacía; verificado por sonda:
  // NL1 1888/1890/1898=0, BE1 1895/1898=0, C1 1897=0, IT1 1898/1899=0,
  // ARG1 1891/1893/1899=0, NLP 1898=0, NIR1 1890=0, con sanity OK en
  // temporadas modernas: NL1-1960=306, BE1-1970=240, NLP-1979=51). Se
  // intentan igual: quedan SIN REGISTRO EN TM en index.json, sin inventar.
  { codigo: 'NL1', tipo: 'wettbewerb', slug: 'eredivisie', nombre: 'Eredivisie', desdeSaison: 1888 },
  { codigo: 'NLP', tipo: 'pokalwettbewerb', slug: 'knvb-beker', nombre: 'KNVB Beker', desdeSaison: 1898 },
  { codigo: 'BE1', tipo: 'wettbewerb', slug: 'jupiler-pro-league', nombre: 'First Division (Bélgica)', desdeSaison: 1895 },
  { codigo: 'C1', tipo: 'wettbewerb', slug: 'super-league', nombre: 'Swiss Super League', desdeSaison: 1897 },
  { codigo: 'IT1', tipo: 'wettbewerb', slug: 'serie-a', nombre: 'Serie A', desdeSaison: 1898, saisonExtraFinal: 1899 },
  { codigo: 'ARG1', tipo: 'wettbewerb', slug: 'primera-division', nombre: 'Primera División (Argentina)', desdeSaison: 1891 },
  { codigo: 'NIR1', tipo: 'wettbewerb', slug: 'premiership', nombre: 'Irish League', desdeSaison: 1890 },
];

/**
 * Competiciones de clubes SIN página en TM, cargadas desde fuentes
 * externas verificables (`--extras`, checkpoint `cp.extras[codigo][saison]`):
 * - FALL (Football Alliance 1889-92): todor66, validada contra RSSSF.
 * - WALC (Welsh Cup 1877-78 a 1898-99): RSSSF wal{AAAA}.html (resultados
 *   por ronda con fecha [Mes Día, sede] en la mayoría de los partidos;
 *   los sin fecha exacta o sin marcador se excluyen y se cuentan).
 * El código WALC (no WALE) marca que la fuente es RSSSF, no TM.
 */
const TORNEOS_EXTRAS = [
  { codigo: 'FALL', nombre: 'Football Alliance', desdeSaison: 1889, hastaSaison: 1891, fuente: 'todor66 (validado vs RSSSF engfootalliancehist)' },
  { codigo: 'WALC', nombre: 'Welsh Cup', desdeSaison: 1877, hastaSaison: 1898, fuente: 'RSSSF wal{AAAA}.html' },
  // Cobertura TM incompleta/faltante 1894-1899 (verificado en vivo): se
  // completa desde RSSSF (copas, rondas finales) y todor66 (Division I).
  { codigo: 'FACR', nombre: 'FA Cup', desdeSaison: 1897, hastaSaison: 1898, fuente: 'RSSSF engcup{AAAA}.html (desde 1ª ronda; TM solo trae el tramo final 1897-99)' },
  { codigo: 'SCUP', nombre: 'SFA Cup', desdeSaison: 1891, hastaSaison: 1898, fuente: 'RSSSF scotcuphistfull.html (desde 1ª ronda; preliminares 1891-99 sin registro)' },
  { codigo: 'FL1X', nombre: 'First Division (- 91/92)', desdeSaison: 1894, hastaSaison: 1897, fuente: 'todor66 Football_League_{AAAA}.html + matriz Wikipedia (TM vacío/parcial 1894-1898)' },
  // Ampliación mundial 1871–1899 desde RSSSF (2026-12-16): TM no tiene
  // partidos pre-1900 fuera del Reino Unido (verificado), pero RSSSF sí
  // publica resultados con fecha exacta para Argentina y Países Bajos, y
  // parciales para Suiza. Italia 1898–99 se carga manual desde Wikipedia/
  // Lega Serie A (6 partidos documentados). Bélgica/Alemania/Bohemia:
  // SIN REGISTRO de fechas (RSSSF solo tablas; ver docs §10).
  { codigo: 'ARGX', nombre: 'Primera División (Argentina)', desdeSaison: 1891, hastaSaison: 1899, fuente: 'RSSSF arg{AAAA}.html (solo filas con fecha exacta y marcador)' },
  { codigo: 'NEDX', nombre: 'Eredivisie', desdeSaison: 1888, hastaSaison: 1898, fuente: 'RSSSF ned{AAAA}.html Eerste Klasse (fechas en brackets)' },
  { codigo: 'SUIX', nombre: 'Swiss Super League', desdeSaison: 1897, hastaSaison: 1898, fuente: 'RSSSF zwit{AAAA}.html (solo partidos con bracket de fecha: el 1º tras cada bracket)' },
  { codigo: 'ITAX', nombre: 'Serie A', desdeSaison: 1898, hastaSaison: 1899, fuente: 'Wikipedia/Lega Serie A, Campionato Italiano 1898-1899 (manual, 6 partidos)' },
];
const TORNEO_EXTRA_POR_CODIGO = Object.fromEntries(TORNEOS_EXTRAS.map((t) => [t.codigo, t]));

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
  let externos = 0;

  // TM corrige a veces el año con un dígito errado (1880 por 1890, 1980 por
  // 1890 — typo de siglo): se recalcula SOLO si el año publicado está a
  // <=12 años de la saison, o difiere en múltiplo de 10 años hasta 110
  // (1980→1890). Si no (ej. 2026 en una saison 1877: dif 149), la página
  // no aplicó la saison pedida y cayó a la temporada actual: la fila NO se
  // carga (sería inventar el año) y se cuenta en `externos`.
  const corregirFecha = (fecha) => {
    const y = Number(fecha.slice(0, 4));
    if (y >= saison && y <= saison + 1) return fecha;
    const dif = y - saison;
    if (Math.abs(dif) > 12 && !((dif % 10 === 0) && Math.abs(dif) <= 110)) return null;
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
      if (textos.length === 1 && /ronda|final|cuartos|octavos|semi-?final|eliminatorias/i.test(textos[0])) {
        etapaActual = textos[0];
      }

      // El marcador es la ÚLTIMA celda "g:g...": antes que él puede venir la
      // hora de inicio ("10:12", "15:30") que también matchea \d+:\d+. El
      // resto de la celda tras el marcador es el detalle ("pen.", "pró.").
      let scoreIdx = -1;
      cells.forEach((c, i) => {
        if (/^\d+:\d+/.test(c)) scoreIdx = i;
      });
      if (scoreIdx < 0) {
        if (cells.includes('-:-')) sinJugar++;
        continue;
      }
      if (cells[0] && /ronda|final|cuartos|octavos|semi-?final|eliminatorias/i.test(cells[0]) && !/\d{4}/.test(cells[0])) {
        etapaActual = cells[0];
      }
      const fecha = fechaActual;
      if (!fecha) {
        externos++;
        continue;
      }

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

      const score = cells[scoreIdx].match(/^(\d+):(\d+)/);
      const detalle = cells[scoreIdx].replace(/^\d+:\d+/, '').trim();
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
        detalle,
        matchId: matchIdTxt != null ? Number(matchIdTxt) : null,
      });
    }
  }
  return { partidos, sinJugar, correcciones, externos };
}

/**
 * Partidos únicos de clubes desde el checkpoint (`cp.torneosClubes`),
 * en orden cronológico, con el formato que consume `calcularMultilateral`
 * (sede local, oficiales, clase 'club').
 */
/**
 * Mapa canónico de clubes (regla de auditoría de IDs): cada club del pool
 * resuelve a UN id canónico.
 * - TM trae ids duplicados para el mismo club (ej. Rangers FC x3): se
 *   agrupan por nombre normalizado y queda el de más PJ como primario
 *   (`tm_id`); el resto se fusiona como alias.
 * - Los sintéticos de fuentes externas (id<0) se resuelven contra los
 *   primarios TM con el mismo buscador del scrapeo; si resuelven, se
 *   fusionan; si no, quedan `pendiente_mapeo` (tmId null, fuera del ELO
 *   y del ranking, pero con identidad estable para registrar sus partidos).
 * Devuelve {remap: Map(idOriginal->idCanonico), metaPorId: Map(idCanonico->
 * {tmId, pendienteMapeo, aliasNombres}), aliasGrupos, pendientes}.
 */
function construirMapaCanonicoClubes(cp, conteoPorId) {
  const entradas = Object.entries(cp.clubes ?? {});
  const remap = new Map();
  const metaPorId = new Map();
  const aliasGrupos = [];
  // 1) Grupos TM (id > 0) por nombre normalizado exacto.
  const grupos = new Map();
  for (const [idStr, v] of entradas) {
    const id = Number(idStr);
    if (!(id > 0)) continue;
    const k = normClub(v.nombre);
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push({ id, nombre: v.nombre });
  }
  const primarios = [];
  for (const [, miembros] of grupos) {
    const primario = [...miembros].sort(
      (a, b) => (conteoPorId.get(b.id) ?? 0) - (conteoPorId.get(a.id) ?? 0) || a.id - b.id,
    )[0];
    primarios.push([String(primario.id), { nombre: primario.nombre }]);
    const aliasNombres = [...new Set(miembros.map((m) => m.nombre))];
    metaPorId.set(primario.id, { tmId: primario.id, pendienteMapeo: false, aliasNombres });
    for (const m of miembros) remap.set(m.id, primario.id);
    if (miembros.length > 1) {
      aliasGrupos.push({
        tmId: primario.id,
        nombre: primario.nombre,
        idsFusionados: miembros.map((m) => m.id).filter((id) => id !== primario.id),
        nombres: aliasNombres,
      });
    }
  }
  // 2) Sintéticos (id < 0): resolver contra primarios TM o pendiente.
  const pendientes = [];
  for (const [idStr, v] of entradas) {
    const id = Number(idStr);
    if (id >= 0) continue;
    const resuelto = buscarClubEnPool(primarios, v.nombre);
    if (resuelto != null) {
      remap.set(id, resuelto);
      const meta = metaPorId.get(resuelto);
      if (meta && !meta.aliasNombres.includes(v.nombre)) meta.aliasNombres.push(v.nombre);
    } else {
      remap.set(id, id);
      metaPorId.set(id, { tmId: null, pendienteMapeo: true, aliasNombres: [v.nombre] });
      pendientes.push({ idInterno: id, nombre: v.nombre });
    }
  }
  return { remap, metaPorId, aliasGrupos, pendientes };
}

function canonicalizarClubes(cp) {
  const porClave = new Map();
  const correcciones = [];
  // Conteo de apariciones por id crudo (para elegir primario entre duplicados TM).
  const conteoPorId = new Map();
  const contar = (lista) => {
    for (const p of lista ?? []) {
      conteoPorId.set(Number(p.localId), (conteoPorId.get(Number(p.localId)) ?? 0) + 1);
      conteoPorId.set(Number(p.visitanteId), (conteoPorId.get(Number(p.visitanteId)) ?? 0) + 1);
    }
  };
  for (const codigo of Object.keys(cp.torneosClubes ?? {})) {
    for (const saison of Object.keys(cp.torneosClubes[codigo] ?? {})) contar(cp.torneosClubes[codigo][saison]?.partidos);
  }
  for (const codigo of Object.keys(cp.extras ?? {})) {
    for (const saison of Object.keys(cp.extras[codigo] ?? {})) contar(cp.extras[codigo][saison]?.partidos);
  }
  const mapaCanonico = construirMapaCanonicoClubes(cp, conteoPorId);
  const canonId = (id) => mapaCanonico.remap.get(Number(id)) ?? Number(id);
  const metaDe = (idCanonico) =>
    mapaCanonico.metaPorId.get(idCanonico) ?? { tmId: idCanonico > 0 ? idCanonico : null, pendienteMapeo: idCanonico < 0, aliasNombres: [] };

  // Índice de partidos TM por par ordenado canónico, para deduplicar extras
  // RSSSF/todor66 contra TM con tolerancia de ±7 días (ej. final FA Cup
  // 1898: TM 16/04, RSSSF 14/04 — es el mismo partido, manda TM). Si el
  // extra difiere en marcador o fecha, el partido TM queda marcado
  // discrepanciaFuentes (no se duplica ni se mezcla).
  const indiceTM = new Map();
  const agregar = (codigo, nombreTorneo, saison, p, fuenteExtra) => {
    const localId = canonId(p.localId);
    const visitanteId = canonId(p.visitanteId);
    const clave = `${codigo}|${p.fecha}|${localId}|${visitanteId}|${p.golesLocal}-${p.golesVisitante}`;
    if (porClave.has(clave)) return;
    const claveIds = `${localId}|${visitanteId}`;
    if (TORNEO_EXTRA_POR_CODIGO[codigo]) {
      const candidatos = indiceTM.get(claveIds) ?? [];
      const hallado = candidatos.find((c) => Math.abs(Date.parse(c.fecha) - Date.parse(p.fecha)) <= 7 * 86400000);
      if (hallado) {
        if (hallado.partido.golesLocal !== p.golesLocal || hallado.partido.golesVisitante !== p.golesVisitante || hallado.fecha !== p.fecha) {
          hallado.partido.discrepanciaFuentes = true;
        }
        return;
      }
    }
    const partido = {
      clavePar: clave,
      fecha: p.fecha,
      anio: Number(p.fecha.slice(0, 4)),
      localId,
      visitanteId,
      golesLocal: p.golesLocal,
      golesVisitante: p.golesVisitante,
      sede: 'local',
      matchId: p.matchId != null ? Number(p.matchId) : null,
      oficial: true,
      torneo: nombreTorneo,
      codigoCompeticion: codigo,
      saison: Number(saison),
      etapa: p.etapa || null,
      detalle: p.detalle || '',
      estadio: p.estadio ?? null,
      ciudad: p.ciudad ?? null,
      arbitro: p.arbitro ?? null,
      asistencia: p.asistencia ?? null,
      resultadoEntretiempo: p.resultadoEntretiempo ?? null,
      fuente: fuenteExtra ?? `Transfermarkt gesamtspielplan ${codigo} ${saison}/${saison + 1}`,
      discrepanciaFuentes: p.discrepanciaFuentes ?? false,
      fuentes: [localId, visitanteId],
      clase: 'club',
    };
    porClave.set(clave, partido);
    if (!TORNEO_EXTRA_POR_CODIGO[codigo]) {
      if (!indiceTM.has(claveIds)) indiceTM.set(claveIds, []);
      indiceTM.get(claveIds).push({ fecha: p.fecha, partido });
    }
  };
  for (const codigo of Object.keys(cp.torneosClubes ?? {}).sort()) {
    const tor = TORNEO_CLUB_POR_CODIGO[codigo];
    if (!tor) continue;
    for (const saison of Object.keys(cp.torneosClubes[codigo]).sort((a, b) => Number(a) - Number(b))) {
      const datos = cp.torneosClubes[codigo][saison] ?? {};
      for (const c of datos.correcciones ?? []) correcciones.push(`${codigo} ${saison}: ${c}`);
      for (const p of datos.partidos ?? []) agregar(codigo, tor.nombre, saison, p);
    }
  }
  // Fuentes externas (Football Alliance todor66, Welsh Cup/RSSSF): mismo
  // pool canónico; el código WALC no pisa al WALE de TM (que viene vacío).
  for (const codigo of Object.keys(cp.extras ?? {}).sort()) {
    const tor = TORNEO_EXTRA_POR_CODIGO[codigo];
    if (!tor) continue;
    for (const saison of Object.keys(cp.extras[codigo]).sort((a, b) => Number(a) - Number(b))) {
      const datos = cp.extras[codigo][saison] ?? {};
      for (const p of datos.partidos ?? []) agregar(codigo, tor.nombre, saison, p, datos.fuente ?? tor.fuente);
    }
  }
  const partidos = [...porClave.values()];
  // Mismo fecha+par con marcadores distintos dentro de TM (ej. FA Cup
  // 1890-02-15): ambas versiones quedan marcadas en discrepancia.
  {
    const porParFecha = new Map();
    for (const p of partidos) {
      const k = `${p.fecha}|${p.localId}|${p.visitanteId}`;
      if (!porParFecha.has(k)) porParFecha.set(k, []);
      porParFecha.get(k).push(p);
    }
    for (const lista of porParFecha.values()) {
      if (lista.length > 1 && new Set(lista.map((p) => `${p.golesLocal}-${p.golesVisitante}`)).size > 1) {
        for (const p of lista) p.discrepanciaFuentes = true;
      }
    }
  }
  const pendientesSet = new Set(mapaCanonico.pendientes.map((p) => p.idInterno));
  const partidosPendientes = partidos.filter((p) => pendientesSet.has(p.localId) || pendientesSet.has(p.visitanteId));
  return {
    partidos: partidos.sort(
      (a, b) =>
        (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0) ||
        a.localId - b.localId ||
        a.visitanteId - b.visitanteId,
    ),
    correcciones,
    mapaCanonico,
    metaDe,
    pendientesSet,
    partidosPendientes,
  };
}

/** Tope de diferencia de goles en el factor (gd=4 → factor máximo ×2.0). */
const GD_TOPE = 4;

function factorGoles(gf, gc) {
  const gd = Math.min(Math.abs(gf - gc), GD_TOPE);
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
  if (/final/.test(e) && !/(octavos|cuartos|semi-?final)/.test(e)) return 1.5;
  if (/semi-?final/.test(e)) return 1.3;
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
  3505: 'usa',
  3510: 'canada',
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
        data.extras ??= {};
        data.torneosClubes ??= {};
        data.clubes ??= {};
        return data;
      }
      console.warn('checkpoint de otra versión, arrancando de cero.');
    }
  } catch (e) {
    console.warn('checkpoint ilegible, arrancando de cero:', e.message);
  }
  return { version: CHECKPOINT_VERSION, naciones: {}, done: {}, detalles: {}, torneosClubes: {}, clubes: {}, extras: {} };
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
            codigoCompeticion: nombreTorneoMostrado(grupo.nombre, localId, visitanteId, p.fecha) === 'British Home Championship' ? 'BHC' : 'AMI',
            etapa: p.etapa || null,
            detalle: p.detalle || '',
            fuentes: [ownerId],
          });
        }
      }
    }
  }

  // Partidos de selecciones SIN registro en TM, con fuente RSSSF verificada:
  // los dos únicos internacionales USA-Canadá del siglo XIX listados tanto
  // en la ficha de resultados de USA como en la de Canadá de RSSSF (TM
  // recién registra a USA desde 1916 y a Canadá desde 1924). RSSSF los
  // marca "Not Official" → oficial:false (W atenuado). Los demás cruces
  // representativos AFA-WFA 1887 y el "Scotland 4-0 Canada" de la gira WFA
  // de 1888 NO figuran en ambas fichas y no se cargan (no inventar).
  for (const m of PARTIDOS_MANUALES_SEL) {
    if (m.fecha.slice(0, 4) < desde || Number(m.fecha.slice(0, 4)) > hasta) continue;
    const clavePar = `${m.fecha}|${Math.min(m.localId, m.visitanteId)}-${Math.max(m.localId, m.visitanteId)}`;
    if ([...porClave.values()].some((x) => x.clavePar === clavePar)) continue;
    porClave.set(`${m.fecha}|${m.localId}|${m.visitanteId}|${m.golesLocal}-${m.golesVisitante}|manual`, {
      clavePar,
      fecha: m.fecha,
      anio: Number(m.fecha.slice(0, 4)),
      localId: m.localId,
      visitanteId: m.visitanteId,
      golesLocal: m.golesLocal,
      golesVisitante: m.golesVisitante,
      sede: 'local',
      matchId: null,
      oficial: false,
      torneo: 'Partidos amistosos',
      codigoCompeticion: 'AMI',
      etapa: null,
      detalle: '',
      estadio: m.estadio ?? null,
      ciudad: m.ciudad ?? null,
      arbitro: m.arbitro ?? null,
      asistencia: m.asistencia ?? null,
      resultadoEntretiempo: m.resultadoEntretiempo ?? null,
      fuente: m.fuente,
      discrepanciaFuentes: m.discrepanciaFuentes ?? false,
      fuentes: [m.localId, m.visitanteId],
    });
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

/** USA-Canadá 1885/1886 según RSSSF (USA: usa-intres-det69; Canadá: can-intres). */
const PARTIDOS_MANUALES_SEL = [
  {
    fecha: '1885-11-28', localId: 3505, visitanteId: 3510, golesLocal: 0, golesVisitante: 1,
    estadio: 'Clark Field (ONT Grounds)', ciudad: 'East Newark, NJ', arbitro: 'J.E. Douglas',
    asistencia: 2000, resultadoEntretiempo: '0:1',
    fuente: 'RSSSF USA - Details of International Matches 1885-1969 y Canada - International Results',
    discrepanciaFuentes: true, // RSSSF (ficha WFA/AFA) da 3.000 espectadores; la ficha USA da 2.000
  },
  {
    fecha: '1886-11-25', localId: 3505, visitanteId: 3510, golesLocal: 3, golesVisitante: 2,
    estadio: 'Clark Field (ONT Grounds)', ciudad: 'East Newark, NJ', arbitro: 'R. Craig',
    asistencia: 2000, resultadoEntretiempo: '0:1',
    fuente: 'RSSSF USA - Details of International Matches 1885-1969 y Canada - International Results',
  },
];

const ronda1 = (n) => Math.round(n * 10) / 10;

/**
 * Recorrido cronológico global desde la base 0 (docs §5.2). Devuelve
 * partidos con ΔELO de ambos lados, acumulados por selección y por año.
 */
function calcularMultilateral(partidosCanonicos, excluirIds = null) {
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
  let excluidosElo = 0;
  for (const p of partidosCanonicos) {
    // Clubes pendiente_mapeo (sin tm_id): sus partidos quedan registrados
    // en el JSON pero FUERA del multilateral (el pool suma cero solo sobre
    // clubes canónicos; nada de ELO partido entre dos identidades).
    if (excluirIds && (excluirIds.has(p.localId) || excluirIds.has(p.visitanteId))) {
      excluidosElo++;
      continue;
    }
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
    // Ajustes v2.0 sobre partidos oficiales definidos por prórroga/penales
    // (detalle de TM): penales ganador 0.75/perdedor 0.25; prórroga
    // ganador 0.85/perdedor 0.15. El marcador sigue mandando en V/E/D y en
    // el factor de goles. Sin empate en el marcador no hay nada que atenuar.
    if (esOficial && p.golesLocal !== p.golesVisitante) {
      const det = String(p.detalle ?? '').toLowerCase();
      const ganoLocal = p.golesLocal > p.golesVisitante;
      if (/pen/.test(det)) sLocal = ganoLocal ? 0.75 : 0.25;
      else if (/pró|pro\.|n\.v\.|a\.e\.t|verläng/.test(det)) sLocal = ganoLocal ? 0.85 : 0.15;
    }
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

  return { partidos, acumulado, porComp, elos, excluidosElo };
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
 * Info del partido desde el header de la página de formación de TM:
 * en el texto plano aparece "0:0 ( 0: 0) Hamilton Crescent | 3.000
 * Espectadores Árbitro: William Keay" (marcador (HT) estadio | asistencia
 * árbitro). Devuelve {estadio, ciudad, arbitro, asistencia,
 * resultadoEntretiempo} con nulls cuando un campo no se puede leer.
 * `ciudad` queda null: TM no la publica en este header (solo el estadio).
 */
function parseMatchInfo(html, nombresOcultar = []) {
  const texto = strip(html);
  const m = texto.match(/\d+:\d+\s*\(\s*(\d+):\s*(\d+)\)\s+([^|]{2,80}?)\s*\|\s*([\d.]+)\s*Espectadores\s*Árbitro:\s*([^\n]{2,60})/i);
  if (!m) return { estadio: null, ciudad: null, arbitro: null, asistencia: null, resultadoEntretiempo: null };
  const estadio = m[3].trim() || null;
  const asistenciaTxt = m[4].replace(/\./g, '');
  const asistencia = /^\d+$/.test(asistenciaTxt) ? Number(asistenciaTxt) : null;
  // Tras el árbitro el texto sigue con los nombres de los equipos
  // ("...Árbitro: William Keay Inglaterra Escocia - Inglaterra"): se corta
  // en el " - " y se retiran los nombres conocidos del final.
  let tokens = m[5].split(' - ')[0].trim().split(/\s+/).filter(Boolean);
  const ocultar = nombresOcultar.map((n) => String(n).trim().toLowerCase()).filter(Boolean);
  let cambio = true;
  while (cambio && tokens.length > 1) {
    cambio = false;
    for (const nombre of ocultar) {
      const nt = nombre.split(/\s+/);
      if (nt.length <= tokens.length && tokens.slice(-nt.length).join(' ').toLowerCase() === nombre) {
        tokens = tokens.slice(0, tokens.length - nt.length);
        cambio = true;
      }
    }
  }
  if (!ocultar.length && tokens.length > 3) tokens = tokens.slice(0, -2);
  const arbitroTokens = [];
  for (const t of tokens.slice(0, 4)) {
    if (!/^[A-ZÁÉÍÓÚÑ][\wÁÉÍÓÚáéíóúñ.'-]*$/.test(t) && !/^[A-Z]\.$/.test(t)) break;
    arbitroTokens.push(t);
  }
  return {
    estadio,
    ciudad: null,
    arbitro: arbitroTokens.length ? arbitroTokens.join(' ') : null,
    asistencia,
    resultadoEntretiempo: `${m[1]}:${m[2]}`,
  };
}

/**
 * Baja la `aufstellung` de cada partido canónico que todavía no tenga
 * detalle guardado en el checkpoint (`cp.detalles[clave]`, clave =
 * fecha|localId|visitanteId). El matchId sale del spielplan; si el
 * checkpoint viejo no lo trae, se resuelve re-fetchando la página del
 * local de esa temporada (cacheado por local+año en esta corrida).
 * Además guarda `info` (parseMatchInfo) en el mismo checkpoint; los
 * detalles viejos sin `info` se re-bajan solo para completarla.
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
    if ((previo?.estado === 'ok' || previo?.estado === 'sin-alineacion') && previo?.info !== undefined) continue;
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
        info: parseMatchInfo(html, [
          ...equipos.map((e) => e.nombre),
          nombreDe(match.localId, cp.naciones),
          nombreDe(match.visitanteId, cp.naciones),
        ]),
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
// Fuentes externas sin TM: Football Alliance (todor66) y Welsh Cup (RSSSF)
// ---------------------------------------------------------------------

const normClub = (s) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&amp;/g, '&')
    .replace(/['’]s\b/g, '') // posesivo: "George's" -> "george" (calza con todor)
    .replace(/['&]/g, '')
    .replace(/\./g, ' ') // "St.Mirren" -> "st mirren" (no "stmirren")
    .replace(/[^a-z0-9&]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)) // "Queens"->"queen", "Druids"->"druid" (ambos lados igual)
    .join(' ')
    .replace(/\s+lyr$/, ''); // sufijo ferroviario: "Newton Heath LYR" -> "newton heath"

const TOKENS_CLUB_IGNORAR = new Set(['fc', 'afc', 'association', 'football', 'club', 'the']);
const claveClub = (s) =>
  normClub(s)
    .split(' ')
    .filter((t) => t && !TOKENS_CLUB_IGNORAR.has(t))
    .sort()
    .join(' ');

/** Nombre canónico para variantes conocidas del mismo club en las fuentes extra. */
const ALIAS_EXTRAS = {
  chirk: 'Chirk AAA',
  'white stars (newtown)': 'Newtown White Stars',
  'white stars': 'Newtown White Stars',
  stoke: 'Stoke City',
  'sheffield wednesday': 'The Wednesday',
  'the wednesday': 'The Wednesday FC',
  druids: 'Druids FC',
  // Nombres largos de todor66/RSSSF -> nombre corto real de TM (verificado
  // contra cp.clubes 2026-12-16: Blackburn, Bolton, Derby, Nott'm Forest,
  // Preston NE, Sheff Utd, West Brom, Wolverhampton, 3LRV, Heart of Midl.,
  // Northwich Vic, Wrexham Olympic, Airdrie...)
  'blackburn rovers': 'Blackburn',
  'bolton wanderers': 'Bolton',
  'derby county': 'Derby',
  'nottingham forest': "Nott'm Forest",
  'preston north end': 'Preston NE',
  'sheffield united': 'Sheff Utd',
  'west bromwich albion': 'West Brom',
  'wolverhampton wanderers': 'Wolverhampton',
  'walsall town swifts': 'Walsall TS',
  'walsall swifts': 'Walsall TS',
  'third lanark': '3LRV',
  'morton greenock': 'Morton',
  'kilmarnock athletic': 'Kilmarnock FC',
  // Iniciales NED de la ficha RSSSF -> nombre TM completo (verificado por búsqueda)
  'h.f.c.': 'Koninklijke HFC Haarlem',
  'h.v.v.': 'HVV Den Haag',
  'heart of midlothian': 'Heart of Midl.',
  'northwich victoria': 'Northwich Vic',
  wrexham: 'Wrexham Olympic',
  // Nombres RSSSF (Ciudad/CLUB) -> nombre TM habitual
  'rangers glasgow': 'Rangers',
  'celtic glasgow': 'Celtic',
  'third lanark glasgow': '3LRV',
  'queens park glasgow': "Queen's Park",
  'clyde glasgow': 'Clyde',
  'st bernards edinburgh': "St Bernard's",
  'hibernian edinburgh': 'Hibernian',
  'abercorn paisley': 'Abercorn',
  'st mirren paisley': 'St Mirren',
  'airdrieonians airdrie': 'Airdrie',
  airdrieonians: 'Airdrie',
  'e stirlingshire falkirk': 'East Stirlingshire',
  'raith rovers kirkcaldy': 'Raith Rovers',
  'fifth krv': '5KRV',
};

/** Alias indexado por la misma normClub (las claves también se normalizan). */
const ALIAS_NORM = new Map(Object.entries(ALIAS_EXTRAS).map(([k, v]) => [normClub(k), v]));

/** Clave de fusión todor/Wikipedia: normaliza con el alias canónico aplicado. */
const claveFusion = (nombre) => normClub(ALIAS_NORM.get(normClub(nombre)) ?? nombre);

function limpiarNombreExtra(s) {
  return String(s ?? '')
    .replace(/<[^>]+>/g, '') // tags de RSSSF (<B>...) en nombres de engcup
    .replace(/\{[^}]*\}/g, '')
    .replace(/['’]s\b/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/'$/, '');
}

/**
 * Resuelve el id TM de un club de fuente externa contra `cp.clubes`
 * (nombre exacto → clave de tokens → alias); si no existe, crea un id
 * sintético negativo estable (queda en el checkpoint) para que el club
 * tenga identidad única dentro del pool aunque TM no lo registre.
 */
/**
 * TM ids homónimos que NUNCA deben absorber un club de otra época/país
 * (verificado en auditoría mundial 2026-12-16): Caledonian FC escocés ≠
 * Caledonians Club de Buenos Aires; Belgrano de Córdoba (1905) ≠ Belgrano
 * Athletic de 1891; el 'High School' del catálogo UK ≠ English High School
 * de Buenos Aires; el 'Victoria' del catálogo UK ≠ Victoria de Wageningen.
 */
const DENYLIST_TM = new Set([32745, 136156, 136903, 136940, 119250]);

/** Búsqueda pura contra un pool [[idStr, {nombre}], ...]: devuelve el id o null (sin crear nada). */
function buscarClubEnPool(entradasSinFiltrar, nombreCrudo) {
  const entradas = entradasSinFiltrar.filter(([id]) => !DENYLIST_TM.has(Number(id)));
  const limpio = limpiarNombreExtra(nombreCrudo);
  const canonico = ALIAS_NORM.get(normClub(limpio)) ?? limpio;
  const vieneDeAlias = ALIAS_NORM.has(normClub(limpio));
  const porNorm = entradas.find(([, v]) => normClub(v.nombre) === normClub(canonico));
  if (porNorm) return Number(porNorm[0]);
  const tokensDe = (nombre) =>
    normClub(nombre).split(' ').filter((t) => t && !TOKENS_CLUB_IGNORAR.has(t));
  const clave = claveClub(canonico);
  const porClave = entradas.filter(([, v]) => claveClub(v.nombre) === clave);
  // La clave sola (1 token distintivo) fusiona homónimos de otro país
  // ("Caledonians Club" BA -> "Caledonian" británico): solo vale con alias
  // explícito verificado o con >=2 tokens distintivos del nombre canónico.
  if (porClave.length && (vieneDeAlias || tokensDe(canonico).length >= 2)) {
    return Number(porClave[0][0]);
  }
  // Subconjunto de tokens (TM corto vs fuente larga y viceversa): todos los
  // tokens del conjunto menor están en el mayor. Se exige candidato único
  // con la menor diferencia de tokens (ej. "Morton Greenock" -> "Morton",
  // "Kilmarnock Athletic" -> "Kilmarnock").
  const tokensCanon = tokensDe(canonico);
  if (tokensCanon.length >= 2) {
    const setCanon = new Set(tokensCanon);
    const candidatos = [];
    for (const [id, v] of entradas) {
      const tv = tokensDe(v.nombre);
      // Ambos lados con >=2 tokens: con un candidato de 1 token el subset
      // fusiona clubes distintos ("Long Eaton Rangers" -> "Rangers FC",
      // "Rhostyllen Victoria" -> "Victoria"). Los casos de 1 token van por
      // alias explícito o quedan pendiente_mapeo.
      if (tv.length < 2) continue;
      const setV = new Set(tv);
      const esSub = tokensCanon.length <= tv.length
        ? tokensCanon.every((t) => setV.has(t))
        : tv.every((t) => setCanon.has(t));
      const dif = Math.abs(tv.length - tokensCanon.length);
      // dif<=1: con más diferencia el subset fusiona clubes distintos por
      // tokens genéricos de ciudad ("Buenos Aires & Rosario Railway AC"
      // dentro de "Buenos Aires FC" si el candidato era el sintético nuevo).
      if (esSub && dif <= 1) candidatos.push({ id: Number(id), dif });
    }
    if (candidatos.length) {
      candidatos.sort((a, b) => a.dif - b.dif || a.id - b.id);
      const mejor = candidatos[0];
      const unico = candidatos.length === 1 || candidatos[1].dif > mejor.dif;
      if (unico) return mejor.id;
    }
  }
  return null;
}

function resolverIdClubExtra(cp, nombreCrudo) {
  const entradas = Object.entries(cp.clubes ?? {});
  const resuelto = buscarClubEnPool(entradas, nombreCrudo);
  if (resuelto != null) return resuelto;
  const limpio = limpiarNombreExtra(nombreCrudo);
  const canonico = ALIAS_NORM.get(normClub(limpio)) ?? limpio;
  const sinteticos = entradas.map(([id]) => Number(id)).filter((n) => n < 0);
  const nuevoId = sinteticos.length ? Math.min(...sinteticos) - 1 : -200001;
  cp.clubes[String(nuevoId)] = { nombre: canonico, sintetico: true };
  return nuevoId;
}

/** todor66 Football Alliance: filas "Sat 07.09.89 | Local | 3-2 | Visitante | HT | att". */
function parseTodorAlliance(html, saison) {
  const partidos = [];
  let excluidos = 0;
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) =>
    [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => strip(c[1])),
  );
  for (const cells of rows) {
    const f = (cells[0] || '').match(/^\w{3}\s+(\d{2})\.(\d{2})\.(\d{2})$/);
    if (!f) continue;
    const m = (cells[2] || '').match(/^(\d+)-(\d+)$/);
    if (!m || !cells[1] || !cells[3]) {
      excluidos++;
      continue;
    }
    const yy = Number(f[3]);
    const fecha = `${yy >= 50 ? 1800 + yy : 1900 + yy}-${f[2]}-${f[1]}`;
    const anio = Number(fecha.slice(0, 4));
    if (anio < saison || anio > saison + 1) {
      excluidos++;
      continue;
    }
    const att = /^\d{1,3}(,\d{3})*$/.test(cells[5] || '') ? Number(cells[5].replace(/,/g, '')) : null;
    partidos.push({
      fecha,
      localNombre: limpiarNombreExtra(cells[1]),
      visitanteNombre: limpiarNombreExtra(cells[3]),
      golesLocal: Number(m[1]),
      golesVisitante: Number(m[2]),
      etapa: null,
      detalle: '',
      estadio: null,
      ciudad: null,
      arbitro: null,
      asistencia: att,
      resultadoEntretiempo: null,
    });
  }
  return { partidos, excluidos };
}

/**
 * Matriz de resultados de Wikipedia de una temporada de Football Alliance
 * ("Home \ Away": filas = local, columnas = visitante; fuente del artículo:
 * Blakeman/Brown/Warsop, The Football Alliance Match by Match, SoccerData).
 * Devuelve Map "localNorm|visitNorm" -> {gf,gc} o null si la celda es "–"
 * (partido no jugado/anulado). Sirve para dirimir duplicados de todor66.
 */
function parseWikipediaAllianceMatrix(html) {
  const mapa = new Map();
  const tables = [...html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi)].map((m) => m[1]);
  for (const t of tables) {
    const rows = [...t.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) =>
      [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => strip(c[1])),
    );
    const headIdx = rows.findIndex((r) => /home/i.test(r[0] || '') && r.length >= 8);
    if (headIdx < 0) continue;
    const dataRows = rows.slice(headIdx + 1).filter((r) => r[0]);
    // Las columnas pueden venir como códigos cortos ("BSG", "BOO"...): en la
    // plantilla de Wikipedia el orden de columnas es el mismo que el de filas.
    const cols = rows[headIdx].slice(1).map((col, i) => (/^[A-Z]{2,4}$/.test(col) ? dataRows[i]?.[0] ?? col : col));
    for (const row of dataRows) {
      if (row.length < cols.length + 1) continue;
      const local = claveFusion(row[0]);
      cols.forEach((col, i) => {
        const celda = row[i + 1] || '';
        const mm = celda.match(/^(\d+)[–-](\d+)$/);
        mapa.set(`${local}|${claveFusion(col)}`, mm ? { gf: Number(mm[1]), gc: Number(mm[2]) } : null);
      });
    }
    if (mapa.size) return mapa;
  }
  return mapa;
}

/**
 * Fusiona las filas de todor66 (fechas) con la matriz de Wikipedia
 * (marcadores): por cada par ordenado local→visitante se queda UNA fila —
 * la que coincide con la matriz; si ninguna coincide se queda la primera
 * fila in-season con el marcador de la matriz (`discrepanciaFuentes`). Las
 * celdas "–" de la matriz (partido anulado/no jugado) se excluyen.
 */
function fusionarAlliance(todorPartidos, matrizWiki, saison = null) {
  const grupos = new Map();
  for (const p of todorPartidos) {
    const clave = `${claveFusion(p.localNombre)}|${claveFusion(p.visitanteNombre)}`;
    if (!grupos.has(clave)) grupos.set(clave, []);
    grupos.get(clave).push(p);
  }
  const partidos = [];
  let excluidos = 0;
  let discrepancias = 0;
  for (const [clave, filas] of grupos) {
    const celda = matrizWiki.get(clave);
    if (matrizWiki.size && celda === null) {
      excluidos += filas.length;
      continue;
    }
    let elegida = filas[0];
    if (celda) {
      const coincide = filas.find((f) => f.golesLocal === celda.gf && f.golesVisitante === celda.gc);
      if (coincide) elegida = coincide;
      else {
        // Sin coincidencia: fila in-season preferida (setiembre de la saison
        // a junio siguiente) para la fecha; el marcador lo manda la matriz.
        let base = filas[0];
        if (saison != null) {
          const inSeason = filas.filter((f) => {
            const y = Number(f.fecha.slice(0, 4));
            const mes = Number(f.fecha.slice(5, 7));
            return (y === saison && mes >= 9) || (y === saison + 1 && mes <= 6);
          });
          if (inSeason.length) base = inSeason.sort((a, b) => a.fecha.localeCompare(b.fecha))[0];
        }
        elegida = { ...base, golesLocal: celda.gf, golesVisitante: celda.gc, discrepanciaFuentes: true };
        discrepancias++;
      }
    }
    excluidos += filas.length - 1;
    partidos.push(elegida);
  }
  // Pares jugados según la matriz pero ausentes de todor66 (sin fecha en la
  // lista de fixtures): no se inventa la fecha, quedan como faltantes.
  const faltantes = [];
  if (matrizWiki.size) {
    for (const [clave, celda] of matrizWiki) {
      if (celda && !grupos.has(clave)) faltantes.push(clave);
    }
  }
  return { partidos, excluidos, discrepancias, faltantes };
}

const MESES_RSSSF = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };

/**
 * RSSSF Welsh Cup (wal{AAAA}.html): segmentos "[Mes Día, sede] Local X-Y
 * Visitante" con la ronda como encabezado suelto en el texto. Solo entran
 * partidos con fecha exacta (mes+día) y marcador numérico; el resto
 * ("date?", "w/o", "drw" sin especificar) se cuenta en `excluidos`.
 */
function parseRsssfWelsh(html, saison) {
  let texto = strip(html);
  // La página mezcla la FAW Welsh Cup con la NWFA Cup y ligas del sur de
  // Gales; el orden varía por temporada (a veces la FAW va al final). Se
  // parsea solo desde el ÚLTIMO heading "FAW Cup AAAA/AA" (el de la
  // sección, no el TOC inicial) hasta la siguiente sección ajena.
  {
    const heads = [...texto.matchAll(/\bFAW Cup \d{4}\/\d{2}\b/g)].map((m) => m.index);
    if (heads.length) texto = texto.slice(heads[heads.length - 1]);
    const inicioDatos = texto.indexOf('[');
    if (inicioDatos >= 0) {
      const resto = texto.slice(inicioDatos);
      const corte = resto.search(/\bNWFA Cup \d{4}\/\d{2}\b|\bNorthern Welsh Football Association\b|\bSouth Wales League\b|\bThe Combination\b|\bGlamorganshire and Monmouthshire\b/);
      if (corte > 0) texto = texto.slice(0, inicioDatos + corte);
    }
  }
  const headings = [...texto.matchAll(/Round \d+|Semi-final(?:\s+Replay)?|Final(?:\s+Replay)?/g)].map((m) => ({
    idx: m.index,
    nombre: m[0],
  }));
  const etapaEn = (idx) => {
    let actual = null;
    for (const h of headings) {
      if (h.idx < idx) actual = h.nombre;
      else break;
    }
    return actual;
  };
  const partidos = [];
  let excluidos = 0;
  let ultimo = null;
  for (const m of texto.matchAll(/\[([^\]]+)\]([^[]*)/g)) {
    const bracket = m[1].trim();
    const resto = m[2] ?? '';
    if (/^aet$/i.test(bracket)) {
      if (ultimo && !ultimo.detalle) ultimo.detalle = 'pró.';
      continue;
    }
    if (/^annulled$/i.test(bracket)) {
      // El partido anterior quedó anulado (se jugó replay): se retira.
      if (ultimo) {
        partidos.pop();
        excluidos++;
        ultimo = null;
      }
      continue;
    }
    const fm = bracket.match(/^([A-Z][a-z]{2}) (\d{1,2})(?:,\s*(.*))?$/);
    if (!fm || !MESES_RSSSF[fm[1]]) continue; // notas entre corchetes: ignorar
    const sm = resto.match(/(\d+)\s*-\s*(\d+)/);
    if (!sm) {
      excluidos++;
      continue;
    }
    let local = resto.slice(0, sm.index).trim();
    let visitante = resto.slice(sm.index + sm[0].length).trim();
    visitante = visitante.split(/\s+(?:Round \d|Semi-final|Final)\b/)[0];
    // "Wrexham Bangor bye" = Wrexham + ítem siguiente "Bangor bye": cortar
    // antes del nombre que sigue a un "bye".
    visitante = visitante.split(/\s+(?=[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\s+bye\b)/)[0];
    visitante = visitante.split(/\s+bye\b/)[0].trim();
    visitante = visitante.split(/\s+NB\b/)[0].trim();
    local = local.replace(/\s+/g, ' ');
    visitante = visitante.replace(/\s+/g, ' ');
    // Sanidad: nombres de club cortos (la prosa de la ficha no es un equipo).
    const sane = (n) => n.length >= 2 && n.length <= 38 && n.split(' ').length <= 5 && !/list of|About this document|Sources|Cupwinners|Table \(|NB:/.test(n);
    if (!local || !visitante || !sane(local) || !sane(visitante) || /bye|w\/o/i.test(local + visitante)) {
      excluidos++;
      continue;
    }
    const mes = MESES_RSSSF[fm[1]];
    const yAnio = Number(mes) >= 9 ? saison : saison + 1;
    const fecha = `${yAnio}-${mes}-${fm[2].padStart(2, '0')}`;
    const partido = {
      fecha,
      localNombre: limpiarNombreExtra(local),
      visitanteNombre: limpiarNombreExtra(visitante),
      golesLocal: Number(sm[1]),
      golesVisitante: Number(sm[2]),
      etapa: etapaEn(m.index),
      detalle: '',
      estadio: fm[3]?.trim() || null,
      ciudad: null,
      arbitro: null,
      asistencia: null,
      resultadoEntretiempo: null,
    };
    partidos.push(partido);
    ultimo = partido;
  }
  return { partidos, excluidos };
}

/** Texto de los bloques <pre> de RSSSF (las tablas vienen en pre, por líneas). */
function textoPre(html) {
  return [...html.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/gi)]
    .map((m) => m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'"))
    .join('\n');
}

const MESES_EN = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };

/**
 * RSSSF engcup{AAAA}.html (FA Cup desde 1ª ronda): líneas "Jan 29 +Local 3
 * Visitante 1" bajo encabezados de ronda; "played at X" = estadio. El
 * marcador visitante puede venir como "l" (typo de 1 en la ficha).
 */
function parseRsssfEngCup(html, saison) {
  const texto = textoPre(html);
  const partidos = [];
  let excluidos = 0;
  let etapa = null;
  const HEADS = /^(1st Round|2nd Round|3rd Round|4th Round|Quarter-finals|Semi-finals|Final|Replays|Replay)$/;
  const fechaDe = (mesTxt, dia) => {
    const mes = MESES_EN[String(mesTxt).toLowerCase().slice(0, 3)];
    if (!mes) return null;
    const y = Number(mes) >= 9 ? saison : saison + 1;
    return `${y}-${mes}-${String(dia).padStart(2, '0')}`;
  };
  for (const lineaRaw of texto.split('\n')) {
    const linea = lineaRaw.trim();
    if (!linea) continue;
    if (HEADS.test(linea)) {
      etapa = linea;
      continue;
    }
    const lm = linea.match(/^([A-Z][a-z]{2})\s+(\d{1,2})\s+(.+)$/);
    if (!lm) continue;
    const resto = lm[3];
    const mm = resto.match(/^(.*?)\s+(\d+)\s+([+*]*\s*.*?)\s+(\d+|l)(?:\s+played at\s+(.+))?$/);
    if (!mm) {
      excluidos++;
      continue;
    }
    const local = mm[1].replace(/^[+*]+\s*/, '').trim();
    const visitante = mm[3].replace(/^[+*]+\s*/, '').trim();
    if (!local || !visitante) {
      excluidos++;
      continue;
    }
    partidos.push({
      fecha: fechaDe(lm[1], lm[2]),
      localNombre: limpiarNombreExtra(local),
      visitanteNombre: limpiarNombreExtra(visitante),
      golesLocal: Number(mm[2]),
      golesVisitante: mm[4] === 'l' ? 1 : Number(mm[4]),
      etapa,
      detalle: '',
      estadio: mm[5]?.trim() || null,
      ciudad: null,
      arbitro: null,
      asistencia: null,
      resultadoEntretiempo: null,
    });
  }
  return { partidos: partidos.filter((p) => p.fecha), excluidos };
}

/**
 * RSSSF scotcuphistfull.html: secciones "#### 1894/95" con rondas
 * "1st Round (24 november 1894):" y líneas "Local(1) - Visitante(NL) 1-5 (*)".
 * Sufijos de división (1)/(2)/(NL) se descartan; los partidos marcados como
 * void en las notas al pie se excluyen; "(12 jan)" tras el marcador es la
 * fecha real si difiere de la del encabezado; "(Aberdeen)" es la sede.
 */
function parseRsssfScotCup(html, saison) {
  // Cada temporada es un bloque <pre> propio (sin título de temporada
  // visible): se parsea bloque por bloque y se conservan los partidos
  // cuya fecha cae en la ventana de la saison pedida. Los símbolos de
  // nota al pie (void, sedes) se resuelven dentro de cada bloque.
  const bloques = [...html.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/gi)].map((m) =>
    m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'"),
  );
  const todos = [];
  let excluidosTotal = 0;
  for (const bloque of bloques) {
    // El archivo mezcla otras copas (Junior Cup con sufijos (x)/(3)/(4)):
    // la Scottish Cup 1889/90-1995/96 se reconoce por su leyenda Div1/Div2/NL
    // y la saison se infiere de la fecha de su primer encabezado de ronda.
    if (!/NL\s*=\s*Non-league/.test(bloque)) continue;
    const parsed = parseRsssfScotCupBloque(bloque);
    if (parsed.blockSaison !== saison) continue;
    excluidosTotal += parsed.excluidos;
    todos.push(...parsed.partidos);
  }
  return { partidos: todos, excluidos: excluidosTotal };
}

function parseRsssfScotCupBloque(textoBloque) {
  const seccion = textoBloque.split('\n');
  const MESES_LARGO = { january: '01', february: '02', march: '03', april: '04', may: '05', june: '06', july: '07', august: '08', september: '09', october: '10', november: '11', december: '12', mrt: '03', mei: '05', okt: '10' };
  const parseFechaLarga = (txt) => {
    const m = String(txt).match(/(\d{1,2})\s+([a-z]+)\s+(\d{4})/i) || String(txt).match(/([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\s*,?\s*(\d{4})/i);
    if (!m) return null;
    if (/^\d/.test(m[1])) {
      const mes = MESES_LARGO[m[2].toLowerCase()] || MESES_EN[m[2].toLowerCase().slice(0, 3)];
      return mes ? `${m[3]}-${mes}-${m[1].padStart(2, '0')}` : null;
    }
    const mes = MESES_EN[m[1].toLowerCase().slice(0, 3)];
    return mes ? `${m[3]}-${mes}-${m[2].padStart(2, '0')}` : null;
  };
  // Saison del bloque por MODA de las fechas con año (hay typos de año en
  // algún encabezado, ej. bloque 1896/97 abre "(9 january 1896)").
  let blockSaison = null;
  {
    const conteo = new Map();
    for (const fm of textoBloque.matchAll(/(\d{1,2})\s+([a-z]{3,9})\s+(\d{4})/gi)) {
      const mes = MESES_EN[fm[2].toLowerCase().slice(0, 3)];
      if (!mes) continue;
      const s = Number(mes) >= 9 ? Number(fm[3]) : Number(fm[3]) - 1;
      conteo.set(s, (conteo.get(s) ?? 0) + 1);
    }
    if (conteo.size) blockSaison = [...conteo.entries()].sort((a, b) => b[1] - a[1])[0][0];
  }
  const parseFechaHeading = (paren) => {
    const conAnio = parseFechaLarga(paren);
    if (conAnio || blockSaison == null) return conAnio;
    // Sin año ("14 mrt"): se infiere de la saison del bloque.
    const m = String(paren).match(/(\d{1,2})\s+([a-z]{3,9})\b/i);
    if (!m) return null;
    const mes = MESES_EN[m[2].toLowerCase().slice(0, 3)];
    if (!mes) return null;
    return `${Number(mes) >= 9 ? blockSaison : blockSaison + 1}-${mes}-${m[1].padStart(2, '0')}`;
  };
  const voidSymbols = new Set();
  for (const l of seccion) {
    const nm = l.trim().match(/^\((.)\)\s+(.+)$/);
    if (nm && /void/i.test(nm[2])) voidSymbols.add(nm[1]);
  }
  const partidos = [];
  let excluidos = 0;
  let etapa = null;
  let fechaHeading = null;
  let estadioHeading = null;
  for (const lRaw of seccion) {
    const l = lRaw.trim();
    if (!l) continue;
    const hm = l.match(/^([A-Za-z0-9][^:]{1,60}):\s*$/);
    if (hm && /round|final|replay|herhaling/i.test(hm[1]) && !/\d+\s*-\s*\d+/.test(hm[1])) {
      etapa = hm[1].trim();
      const paren = l.match(/\(([^)]*)\)\s*:\s*$/)?.[1] ?? '';
      fechaHeading = parseFechaHeading(paren);
      estadioHeading = null;
      const antesFecha = paren.split(/,?\s*\d{1,2}\s+/)[0]?.trim();
      if (antesFecha && /[A-Z]/.test(antesFecha) && !/^\d/.test(antesFecha) && antesFecha.length >= 4) estadioHeading = antesFecha;
      continue;
    }
    const mm = l.match(/^(.+?)\s+-\s+(.+?)\s{2,}(\d+)\s*-\s*(\d+)(.*)$/);
    if (!mm) continue;
    const limpiar = (n) => n.replace(/\s*\([^)]*\)\s*$/, '').trim();
    const local = limpiar(mm[1]);
    const visitante = limpiar(mm[2]);
    const cola = mm[5] || '';
    // Notas entre paréntesis tras el marcador: símbolo/void, fecha real, sede.
    let esVoid = false;
    let fechaReal = null;
    let estadio = estadioHeading;
    for (const pm of cola.matchAll(/\(([^)]*)\)/g)) {
      const nota = pm[1].trim();
      if (voidSymbols.has(nota)) esVoid = true;
      else if (/^\d{1,2}\s+[a-z]{3,9}$/i.test(nota)) {
        // "(12 jan)" tras el marcador: fecha real relativa al encabezado.
        const dm = nota.match(/(\d{1,2})\s+([a-z]{3,9})/i);
        const mes = MESES_EN[dm[2].toLowerCase().slice(0, 3)];
        if (mes && fechaHeading) {
          const hy = Number(fechaHeading.slice(0, 4));
          const hm = Number(fechaHeading.slice(5, 7));
          const mesNum = Number(mes);
          const anioReal = mesNum >= 9 ? (hm >= 9 ? hy : hy - 1) : (hm >= 9 ? hy + 1 : hy);
          fechaReal = `${anioReal}-${mes}-${dm[1].padStart(2, '0')}`;
        }
      } else if (nota.length > 1 && !voidSymbols.has(nota)) {
        estadio = nota;
      }
    }
    if (esVoid || !local || !visitante) {
      excluidos++;
      continue;
    }
    const fecha = fechaReal ?? fechaHeading;
    if (!fecha) {
      excluidos++;
      continue;
    }
    partidos.push({
      fecha,
      localNombre: limpiarNombreExtra(local),
      visitanteNombre: limpiarNombreExtra(visitante),
      golesLocal: Number(mm[3]),
      golesVisitante: Number(mm[4]),
      etapa,
      detalle: '',
      estadio: estadio ?? null,
      ciudad: null,
      arbitro: null,
      asistencia: null,
      resultadoEntretiempo: null,
    });
  }
  return { partidos, excluidos, blockSaison };
}

/**
 * Matriz todor66 de liga (páginas Football_League_{AAAA}.html sin lista
 * semanal): por equipo hay fila de fechas ("19.10") y fila de marcadores
 * ("3:1"); la fecha de la celda es la del partido de local del equipo de
 * la fila. Las columnas vienen como códigos cortos en el mismo orden que
 * las filas de equipos. Diagonal "----" se saltea.
 */
function parseTodorMatriz(html, saison) {
  const tables = [...html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi)].map((m) => m[1]);
  for (const t of tables) {
    const rows = [...t.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) =>
      [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => strip(c[1])),
    );
    const headIdx = rows.findIndex((r) => r[0] === 'Team' && r.length >= 8);
    if (headIdx < 0) continue;
    const nCols = rows[headIdx].length - 1;
    const equipos = [];
    const partidos = [];
    let excluidos = 0;
    for (let i = headIdx + 1; i < rows.length; i++) {
      const filaFechas = rows[i];
      const filaScores = rows[i + 1];
      if (!filaFechas?.[0] || !filaScores) break;
      const local = limpiarNombreExtra(filaFechas[0]);
      equipos.push(local);
      for (let c = 1; c <= nCols; c++) {
        const celdaFecha = filaFechas[c] || '';
        // La fila de marcadores no trae celda de equipo: su índice 0 es el
        // "----" diagonal y el marcador de la columna c está en c-1.
        const celdaScore = filaScores[c - 1] || '';
        if (/^-+$/.test(celdaFecha) || /^-+$/.test(celdaScore)) continue;
        const fm = celdaFecha.match(/^(\d{1,2})\.(\d{1,2})$/);
        const sm = celdaScore.match(/(\d+)\s*:\s*(\d+)/);
        if (!fm || !sm) {
          if (celdaFecha || celdaScore) excluidos++;
          continue;
        }
        const mesNum = Number(fm[2]);
        const anio = mesNum >= 9 ? saison : saison + 1;
        partidos.push({
          fecha: `${anio}-${fm[2].padStart(2, '0')}-${fm[1].padStart(2, '0')}`,
          localNombre: local,
          visitanteNombre: null, // se completa abajo con el orden de filas
          _colIdx: c,
          golesLocal: Number(sm[1]),
          golesVisitante: Number(sm[2]),
          etapa: null,
          detalle: '',
          estadio: null,
          ciudad: null,
          arbitro: null,
          asistencia: null,
          resultadoEntretiempo: null,
        });
      }
      i++; // saltear fila de marcadores
    }
    for (const p of partidos) {
      p.visitanteNombre = equipos[p._colIdx - 1] ?? null;
      delete p._colIdx;
      if (!p.visitanteNombre || p.visitanteNombre === p.localNombre) excluidos++;
    }
    return { partidos: partidos.filter((p) => p.visitanteNombre && p.visitanteNombre !== p.localNombre), excluidos };
  }
  return { partidos: [], excluidos: 0 };
}

/**
 * Fetch para fuentes RSSSF con fallback de encoding: si el texto UTF-8 trae
 * reemplazos (páginas en latin1 como Argentina/Suiza), se re-decodifica.
 */
async function fetchHtmlAuto(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'es-AR,es;q=0.9,en;q=0.8' },
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} en ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  let texto = buf.toString('utf8');
  if (texto.includes('�')) texto = new TextDecoder('latin1').decode(buf);
  return texto;
}

/**
 * Expande el catálogo de clubes con ids reales de TM buscados por nombre
 * (para clubes de fuentes externas que sobrevivieron: Koninklijke HFC,
 * Genoa, Grasshopper...). Solo acepta hits con nombre normalizado/clave
 * idénticos a la búsqueda y sin sufijos de juvenil/reserva; lo demás queda
 * pendiente_mapeo en la canonicalización. Nunca inventa un tm_id.
 */
async function ampliarCatalogoTM(cp, nombres) {
  cp.clubes ??= {};
  const vistos = new Set();
  for (const nombreCrudo of nombres) {
    const limpio = limpiarNombreExtra(nombreCrudo);
    const k = normClub(limpio);
    if (!k || vistos.has(k) || /^(ii|iii|iv)\b/.test(k.split(' ').pop() ?? '')) continue;
    vistos.add(k);
    if (buscarClubEnPool(Object.entries(cp.clubes), limpio) != null) continue;
    try {
      // Se busca por el nombre canónico (alias aplicado), no por la forma cruda.
      const canonico = ALIAS_NORM.get(normClub(limpio)) ?? limpio;
      const url = `${BASE}/schnellsuche/ergebnis/schnellsuche?query=${encodeURIComponent(canonico)}`;
      const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'es-AR,es;q=0.9' } });
      if (!res.ok) continue;
      const html = await res.text();
      const hits = [...html.matchAll(/href="\/[^"]*\/startseite\/verein\/(\d+)[^"]*"[^>]*>([\s\S]*?)<\/a>/g)]
        .map((m) => ({ id: Number(m[1]), nombre: limpiarNombreExtra(strip(m[2])) }))
        .filter((x) => x.nombre && !/\bU(17|19|21|23)\b/.test(x.nombre) && !/\bII\b/.test(x.nombre));
      // Solo nombre normalizado exacto contra el canónico buscado: la clave
      // sola fusiona clubes distintos con el mismo token principal
      // (Belgrano FC 1891 -> Belgrano de Córdoba; Genoa -> Genoa CFC queda
      // pendiente, que es lo seguro).
      const hit = hits.find((x) => normClub(x.nombre) === normClub(canonico) && !DENYLIST_TM.has(x.id));
      if (hit && !cp.clubes[String(hit.id)]) cp.clubes[String(hit.id)] = { nombre: hit.nombre };
    } catch {
      // Sin resultado en TM: el club queda pendiente_mapeo (correcto).
    }
    await sleep(900);
  }
}

const escRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * RSSSF Argentina (arg{AAAA}.html): resultados con fecha exacta en tres
 * formatos según la temporada: bracket antes/después de la línea (1891),
 * prefijo "Month D :" inline (1893) y bracket prefijo "[Mon D]" (1895+).
 * La segmentación usa la lista de clubes de la tabla final de la propia
 * ficha (ClubA marcador ClubB ClubA marcador ClubB...), ignorando sedes,
 * goleadores y alineaciones. Walkovers sin marcador (awd/w:l) se excluyen.
 */
function parseRsssfArgentina(html, saison) {
  const lineas = textoPre(html).split('\n');
  const clubes = new Set();
  for (const l of lineas) {
    const m = l.match(/^\s*\d+\.\s*(.+?)\s+\d+\s+\d+\s+\d+\s+\d+(?:\s|:|-)/);
    if (m) {
      const nombre = m[1].split(/\s*\(/)[0].trim();
      if (nombre.length >= 3) clubes.add(nombre);
    }
  }
  const listaClubes = [...clubes].sort((a, b) => b.length - a.length);
  if (!listaClubes.length) return { partidos: [], excluidos: 0 };
  // Los resultados usan formas cortas ("Flores Athletic" por "Flores
  // Athletic Club", "…Railway" singular): se agregan variantes.
  const variantes = new Set();
  for (const c of listaClubes) {
    variantes.add(c);
    variantes.add(c.replace(/\s+Club$/i, ''));
    variantes.add(c.replace(/\s+Athletic Club$/i, ' Athletic'));
    variantes.add(c.replace(/\s+Athletic Club$/i, ' AC'));
    variantes.add(c.replace(/\s+Football Club$/i, ' FC'));
    if (/s$/i.test(c)) variantes.add(c.slice(0, -1));
  }
  const alternancia = [...variantes].sort((a, b) => b.length - a.length).map(escRegExp).join('|');
  const reTokens = new RegExp(`(${alternancia})|(\\d+)\\s*:\\s*(\\d+)`, 'gi');
  const MESES_LARGO_ARG = { january: '01', february: '02', march: '03', april: '04', may: '05', june: '06', july: '07', august: '08', september: '09', october: '10', november: '11', december: '12' };
  const mesDe = (txt) => MESES_LARGO_ARG[String(txt).toLowerCase()] || MESES_EN[String(txt).toLowerCase().slice(0, 3)];
  const fechaDe = (mesNum, dia) => (mesNum ? `${saison}-${mesNum}-${String(dia).padStart(2, '0')}` : null);

  const partidos = [];
  let excluidos = 0;
  let enResultados = false;
  let fechaPendiente = null;
  let ultimosSinFecha = [];
  let modoPlayoff = false;
  let playoffHecho = false;

  const segmentar = (texto, fecha) => {
    const tokens = [];
    for (const m of texto.matchAll(reTokens)) {
      if (m[1]) tokens.push({ tipo: 'club', nombre: m[1].trim() });
      else tokens.push({ tipo: 'score', gf: Number(m[2]), gc: Number(m[3]) });
    }
    const creados = [];
    for (let i = 0; i + 2 < tokens.length + 1 && i + 2 <= tokens.length - 1; i++) {
      if (tokens[i].tipo === 'club' && tokens[i + 1].tipo === 'score' && tokens[i + 2].tipo === 'club') {
        // Club canónico: el nombre tal cual aparece en la tabla.
        const canon = (n) => listaClubes.find((c) => normClub(c) === normClub(n)) ?? n;
        creados.push({
          fecha,
          localNombre: limpiarNombreExtra(canon(tokens[i].nombre)),
          visitanteNombre: limpiarNombreExtra(canon(tokens[i + 2].nombre)),
          golesLocal: tokens[i + 1].gf,
          golesVisitante: tokens[i + 1].gc,
          etapa: null,
          detalle: /\baet\b|extra time/i.test(texto) ? 'pró.' : '',
          estadio: null,
          ciudad: null,
          arbitro: null,
          asistencia: null,
          resultadoEntretiempo: null,
        });
        i += 2;
      }
    }
    return creados;
  };

  for (const lineaRaw of lineas) {
    const linea = lineaRaw.replace(/<[^>]+>/g, '').trim();
    if (!linea) continue;
    // Tras el heading de playoff (1891) solo se acepta el partido de
    // desempate con fecha propia; el resto de la ficha (alineaciones,
    // tablas) no genera partidos.
    if (!modoPlayoff && linea.length < 70 && !/^\./.test(linea) && /badgets playoff|play-?off\s*:/i.test(linea)) {
      modoPlayoff = true;
      fechaPendiente = null;
      ultimosSinFecha = [];
      continue;
    }
    if (playoffHecho) break;
    // Fecha inline en medio de la línea ("May 21 : ... May 23 : ...") o
    // bracket prefijo: se corta la línea en segmentos por fecha.
    const cortes = [];
    for (const m of linea.matchAll(/(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})\s*:/gi)) {
      cortes.push({ idx: m.index, fin: m.index + m[0].length, fecha: fechaDe(mesDe(m[1]), m[2]) });
    }
    for (const m of linea.matchAll(/\[([A-Z][a-z]{2}) (\d{1,2})(?:, \d{4})?\]/g)) {
      cortes.push({ idx: m.index, fin: m.index + m[0].length, fecha: fechaDe(mesDe(m[1]), m[2]) });
    }
    cortes.sort((a, b) => a.idx - b.idx);
    const soloBracket = /^\[[A-Z][a-z]{2} \d{1,2}(?:, \d{4})?[^\]]*\]\s*$/.test(linea);
    if (soloBracket) {
      const m = linea.match(/\[([A-Z][a-z]{2}) (\d{1,2})/);
      const f = fechaDe(mesDe(m[1]), m[2]);
      if (ultimosSinFecha.length) {
        for (const p of ultimosSinFecha) p.fecha = f;
        ultimosSinFecha = [];
        fechaPendiente = null;
      } else {
        fechaPendiente = f;
      }
      enResultados = true;
      continue;
    }
    if (!modoPlayoff && !cortes.length && !fechaPendiente && !/awd|w:\s*l/i.test(linea)) {
      // Línea de resultados sin fecha todavía vista (formato 1891, fecha después).
      if (!/^\s*\d+\./.test(linea)) {
        const creados = segmentar(linea, null);
        if (creados.length) { ultimosSinFecha.push(...creados); partidos.push(...creados); enResultados = true; }
      }
      continue;
    }
    enResultados = true;
    if (!cortes.length) {
      const creados = segmentar(linea, fechaPendiente);
      for (const p of creados) { if (!p.fecha) ultimosSinFecha.push(p); partidos.push(p); if (modoPlayoff && p.fecha) playoffHecho = true; }
      if (creados.length) fechaPendiente = null;
      continue;
    }
    // Segmentos con fecha propia dentro de la línea.
    let desde = 0;
    let fechaActual = fechaPendiente;
    for (const c of cortes) {
      if (c.idx > desde) {
        const creados = segmentar(linea.slice(desde, c.idx), fechaActual);
        for (const p of creados) { if (!p.fecha) ultimosSinFecha.push(p); partidos.push(p); if (modoPlayoff && p.fecha) playoffHecho = true; }
      }
      fechaActual = c.fecha;
      desde = c.fin;
    }
    if (desde < linea.length) {
      const creados = segmentar(linea.slice(desde), fechaActual);
      for (const p of creados) { if (!p.fecha) ultimosSinFecha.push(p); partidos.push(p); if (modoPlayoff && p.fecha) playoffHecho = true; }
    }
    // La fecha de la línea también vale para las líneas siguientes sin
    // fecha propia (formato 1893: fecha en línea propia, partidos después).
    fechaPendiente = fechaActual;
  }
  const validos = partidos.filter((p) => {
    if (!p.fecha || !p.fecha.startsWith(String(saison))) { excluidos++; return false; }
    return true;
  });
  return { partidos: validos, excluidos };
}

/**
 * RSSSF Países Bajos (ned{AAAA}.html, AAAA = año de cierre): partidos de
 * Eerste Klasse con bracket "[Mon D, YYYY; sede]" en líneas propias y
 * marcador "Local X-Y Visitante [half-time: x-y]". Se recorta por anchors:
 * desde name="eerste"/"1afd1" hasta name="tweede"/"holdert...", más el
 * slice de playoff name="1lk" si existe. Sin Eerste explícita (1888/89)
 * se toma todo desde el primer bracket.
 */
/**
 * Whitelist Eerste Klasse de una temporada desde las tablas finales de
 * RSSRF (nedamahistwest/oost): nombres cortos tal cual los usa la ficha.
 * Devuelve Set de normClub o null si la temporada no está en la tabla.
 */
function parseNedTablaClubes(htmlTablas, saison) {
  const lineas = textoPre(htmlTablas)
    .split('\n')
    .map((l) => l.replace(/<[^>]+>/g, '').trim());
  const esHeadingTemporada = (l) => /^\[?\d{4}-\d{4}\]?$/.test(l);
  const ini = lineas.findIndex((l) => l === `[${saison}-${saison + 1}]` || l === `${saison}-${saison + 1}`);
  if (ini < 0) return null;
  const clubes = new Set();
  for (let i = ini + 1; i < lineas.length; i++) {
    if (esHeadingTemporada(lineas[i])) break;
    const m = lineas[i].match(/^\d+\.\s*(.+?)\s+(?:\d+\s+){5}\d+\s*-\s*\d+/);
    // Clave sin espacios: la tabla usa "HFC" y los partidos "H.F.C.".
    if (m) clubes.add(normClub(m[1].trim()).replace(/\s+/g, ''));
  }
  return clubes.size ? clubes : null;
}

function parseRsssfNetherlands(html, saison, whitelist = null) {
  // Los anchors de sección viven en el texto <pre> (<a name="eerste">…):
  // se recorta sobre el texto <pre> ya unido.
  const crudo = [...html.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/gi)].map((m) => m[1]).join('\n');
  const idxDesde = crudo.search(/<a\s+name=["']?(eerste|1afd1)/i);
  const idxBracket = crudo.search(/\[([A-Z][a-z]{2}) \d{1,2}, \d{4}/);
  const desde = idxDesde >= 0 ? idxDesde : Math.max(0, idxBracket);
  const finDe = (de) => {
    const m = crudo.slice(de).search(/<a\s+name=["']?(tweede|2afd|beker|onderbonden|onder|matches|oams)/i);
    return m >= 0 ? de + m : crudo.length;
  };
  const hasta = finDe(desde);
  const trozos = [crudo.slice(desde, hasta)];
  const idxLk = crudo.search(/<a\s+name=["']?1lk/i);
  if (idxLk >= 0 && idxLk >= hasta) trozos.push(crudo.slice(idxLk, finDe(idxLk)));
  const partidos = [];
  let excluidos = 0;
  for (const trozo of trozos) {
    let fechaActual = null;
    let estadioActual = null;
    for (const lineaRaw of trozo.split('\n')) {
      const linea = strip(lineaRaw);
      if (!linea) continue;
      const bm = linea.match(/^\[([A-Z][a-z]{2}) (\d{1,2}), (\d{4})(?:;\s*([^\]]*))?\]/);
      if (bm) {
        const mes = MESES_EN[bm[1].toLowerCase().slice(0, 3)];
        fechaActual = mes ? `${bm[3]}-${mes}-${bm[2].padStart(2, '0')}` : null;
        estadioActual = bm[4]?.trim() || null;
        continue;
      }
      const mm = linea.match(/^(.+?)\s{1,}(\d+)\s*-\s*(\d+)\s+(.+)$/);
      if (!mm) continue;
      let visitante = mm[4].trim();
      let ht = null;
      const hm = visitante.match(/\[half-time:\s*(\d+)\s*-\s*(\d+)\]/i);
      if (hm) { ht = `${hm[1]}:${hm[2]}`; visitante = visitante.slice(0, hm.index).trim(); }
      visitante = visitante.replace(/\s*\[.*$/, '').trim();
      const local = mm[1].trim();
      // Guardas anti-basura (tablas de posiciones, reservas, prosa): sin
      // fecha no hay partido; sin nombre de club plausible tampoco.
      const esReserva = /\b(II|III)\s*$/.test(local) || /\b(II|III)\s*$/.test(visitante);
      const esRepresentativo = /^(Noord-Holland|Zuid-Holland)$/.test(local) || /^(Noord-Holland|Zuid-Holland)$/.test(visitante);
      // Whitelist con tolerancia de sufijo inicial de ciudad ("Sparta R."
      // cuenta como Sparta; sufijo de hasta 2 caracteres sin espacios).
      const enWhitelist = (nombre) => {
        if (!whitelist) return true;
        const k = normClub(nombre).replace(/\s+/g, '');
        if (whitelist.has(k)) return true;
        for (const wl of whitelist) {
          if (k.startsWith(wl) && k.length - wl.length <= 2) return true;
        }
        return false;
      };
      const fueraDeWhitelist = whitelist && (!enWhitelist(local) || !enWhitelist(visitante));
      if (
        !fechaActual || !local || !visitante || local.length > 45 || visitante.length > 45 ||
        /^\d/.test(local) || /^\d+$/.test(visitante) || esReserva || esRepresentativo || fueraDeWhitelist ||
        local.split(/\s+/).length > 5 || visitante.split(/\s+/).length > 5
      ) {
        excluidos++;
        continue;
      }
      partidos.push({
        fecha: fechaActual,
        localNombre: limpiarNombreExtra(local),
        visitanteNombre: limpiarNombreExtra(visitante),
        golesLocal: Number(mm[2]),
        golesVisitante: Number(mm[3]),
        etapa: null,
        detalle: '',
        estadio: estadioActual,
        ciudad: null,
        arbitro: null,
        asistencia: null,
        resultadoEntretiempo: ht,
      });
    }
  }
  return { partidos, excluidos };
}

/**
 * RSSSF Suiza (zwit{AAAA}.html): bracket "[Nov 20 in Zürich]" en línea
 * propia y partidos por línea "Local X-Y Visitante". Solo el PRIMER
 * partido tras cada bracket tiene fecha exacta; el resto se excluye
 * (sin inventar fechas).
 */
function parseRsssfSwiss(html, saison) {
  const lineas = textoPre(html).split('\n');
  const partidos = [];
  let excluidos = 0;
  let fechaActual = null;
  let estadioActual = null;
  for (const lineaRaw of lineas) {
    const linea = lineaRaw.trim();
    if (!linea) continue;
    const bm = linea.match(/^\[([A-Z][a-z]{2}\.?|[A-Z][a-z]+) (\d{1,2}) in ([^\]]+)\]\s*$/);
    if (bm) {
      const mes = MESES_EN[bm[1].toLowerCase().slice(0, 3)];
      const mesNum = mes ? Number(mes) : 0;
      fechaActual = mes ? `${mesNum >= 9 ? saison : saison + 1}-${mes}-${bm[2].padStart(2, '0')}` : null;
      estadioActual = bm[3]?.trim() || null;
      continue;
    }
    const mm = linea.match(/^(.+?)\s+(\d+)\s*-\s*(\d+)\s+(.+)$/);
    if (!mm) continue;
    const local = mm[1].trim();
    const visitante = mm[4].trim();
    if (!fechaActual || !local || !visitante || local.length > 45 || visitante.length > 45 || /^{/.test(local)) {
      excluidos++;
      continue;
    }
    partidos.push({
      fecha: fechaActual,
      localNombre: limpiarNombreExtra(local),
      visitanteNombre: limpiarNombreExtra(visitante),
      golesLocal: Number(mm[2]),
      golesVisitante: Number(mm[3]),
      etapa: null,
      detalle: '',
      estadio: estadioActual,
      ciudad: null,
      arbitro: null,
      asistencia: null,
      resultadoEntretiempo: null,
    });
    fechaActual = null; // solo el primero tras el bracket tiene fecha
    estadioActual = null;
  }
  return { partidos, excluidos };
}

/** Italia 1898–1899 manual (Wikipedia/Lega Serie A): 3 + 3 partidos con fecha exacta. */
const PARTIDOS_MANUALES_ITA = {
  1898: [
    { fecha: '1898-05-08', localNombre: 'Internazionale Torino', visitanteNombre: 'FBC Torinese', golesLocal: 2, golesVisitante: 1, etapa: 'Semifinal', detalle: '', estadio: 'Velodromo Umberto I, Torino', arbitro: 'Adolf Jourdan', asistencia: 50 },
    { fecha: '1898-05-08', localNombre: 'Ginnastica Torino', visitanteNombre: 'Genoa', golesLocal: 0, golesVisitante: 2, etapa: 'Semifinal', detalle: '', estadio: 'Velodromo Umberto I, Torino', arbitro: 'Adolf Jourdan', asistencia: 50 },
    { fecha: '1898-05-08', localNombre: 'Internazionale Torino', visitanteNombre: 'Genoa', golesLocal: 1, golesVisitante: 2, etapa: 'Final', detalle: 'pró.', estadio: 'Velodromo Umberto I, Torino', arbitro: 'Adolf Jourdan', asistencia: 100 },
  ],
  1899: [
    { fecha: '1899-04-02', localNombre: 'Ginnastica Torino', visitanteNombre: 'FBC Torinese', golesLocal: 2, golesVisitante: 0, etapa: 'Clasificación Piedmont', detalle: 'pró.', estadio: null, arbitro: null, asistencia: null },
    { fecha: '1899-04-09', localNombre: 'Internazionale Torino', visitanteNombre: 'Ginnastica Torino', golesLocal: 2, golesVisitante: 0, etapa: 'Clasificación Piedmont', detalle: '', estadio: null, arbitro: null, asistencia: null },
    { fecha: '1899-04-16', localNombre: 'Genoa', visitanteNombre: 'Internazionale Torino', golesLocal: 3, golesVisitante: 1, etapa: 'Final', detalle: '', estadio: null, arbitro: null, asistencia: null },
  ],
};

async function scrapeExtras(cp, desde, hasta) {
  cp.extras ??= {};
  cp.clubes ??= {};
  // ITAX: ediciones de un solo año calendario (1899 = saison_id 1899), fuera
  // del rango saison <= hasta-1 de las ligas que cruzan el cambio de año.
  const enRango = (saison, tor) =>
    saison >= desde - 1 && saison <= Math.max(hasta - 1, tor?.codigo === 'ITAX' ? tor.hastaSaison : -Infinity);
  let cacheNedWest = undefined;
  let cacheNedOost = undefined;
  const resolver = (lista) =>
    lista.map((p) => ({
      fecha: p.fecha,
      localId: resolverIdClubExtra(cp, p.localNombre),
      visitanteId: resolverIdClubExtra(cp, p.visitanteNombre),
      golesLocal: p.golesLocal,
      golesVisitante: p.golesVisitante,
      etapa: p.etapa || null,
      detalle: p.detalle || '',
      estadio: p.estadio ?? null,
      ciudad: p.ciudad ?? null,
      arbitro: p.arbitro ?? null,
      asistencia: p.asistencia ?? null,
      resultadoEntretiempo: p.resultadoEntretiempo ?? null,
      discrepanciaFuentes: p.discrepanciaFuentes ?? false,
    }));

  for (const tor of TORNEOS_EXTRAS) {
    for (let saison = tor.desdeSaison; saison <= tor.hastaSaison; saison++) {
      if (!enRango(saison, tor)) continue;
      cp.extras[tor.codigo] ??= {};
      if (cp.extras[tor.codigo][String(saison)]) continue;
      let datos = null;
      try {
        if (tor.codigo === 'FALL' || tor.codigo === 'FL1X') {
          // todor66 (fechas) fusionado con la matriz de marcadores de
          // Wikipedia: FALL usa la página Football_Alliance_AAAA-AAAA de
          // todor66; FL1X (huecos TM de Division I) Football_League_AAAA.
          const url = tor.codigo === 'FALL'
            ? `http://www.todor66.com/football/England/Football_League_Division_II/Football_Alliance_${saison}-${saison + 1}.html`
            : `http://www.todor66.com/football/England/Football_League_${saison + 1}.html`;
          const html = await fetchHtml(url);
          let parsed = tor.codigo === 'FALL' ? parseTodorAlliance(html, saison) : parseTodorMatriz(html, saison);
          if (tor.codigo === 'FALL') {
            // Algunas páginas todor66 de Alliance no traen lista semanal
            // completa: si la matriz todor66 tiene más partidos, manda ella.
            const porMatriz = parseTodorMatriz(html, saison);
            if (porMatriz.partidos.length > parsed.partidos.length) parsed = porMatriz;
          }
          let fusion = { partidos: parsed.partidos, excluidos: parsed.excluidos, discrepancias: 0, faltantes: [] };
          try {
            const sufijo = `${saison}%E2%80%93${String((saison + 1) % 100).padStart(2, '0')}`;
            const wikiUrl = tor.codigo === 'FALL'
              ? `https://en.wikipedia.org/wiki/${sufijo}_Football_Alliance`
              : `https://en.wikipedia.org/wiki/${sufijo}_Football_League`;
            // Fetch directo: el detector anti-bot de TM marca falso positivo
            // en páginas de Wikipedia (contienen la palabra captcha).
            const rw = await fetch(wikiUrl, { headers: { 'User-Agent': UA } });
            if (!rw.ok) throw new Error(`HTTP ${rw.status} en ${wikiUrl}`);
            const matriz = parseWikipediaAllianceMatrix(await rw.text());
            if (matriz.size) fusion = fusionarAlliance(parsed.partidos, matriz, saison);
          } catch (e) {
            console.warn(`  extras ${tor.codigo} ${saison}: sin matriz Wikipedia (${e.message}), queda todor66 tal cual`);
          }
          datos = {
            partidos: resolver(fusion.partidos),
            excluidos: fusion.excluidos,
            discrepancias: fusion.discrepancias,
            faltantes: fusion.faltantes,
            fuente: tor.codigo === 'FALL'
              ? 'todor66 (fechas) + matriz Wikipedia (marcadores), validado vs RSSSF'
              : 'todor66 Football League Division I (fechas) + matriz Wikipedia (marcadores); TM incompleto/vacío en esas saisons',
          };
        } else if (tor.codigo === 'ARGX' || tor.codigo === 'NEDX' || tor.codigo === 'SUIX') {
          const urls = {
            ARGX: `https://www.rsssf.org/tablesa/arg${saison}.html`,
            NEDX: `https://www.rsssf.org/tablesn/ned${saison + 1}.html`,
            SUIX: `https://www.rsssf.org/tablesz/zwit${saison + 1}.html`,
          };
          const html = await fetchHtmlAuto(urls[tor.codigo]);
          let parsed;
          if (tor.codigo === 'ARGX') {
            parsed = parseRsssfArgentina(html, saison);
          } else if (tor.codigo === 'NEDX') {
            // Whitelist Eerste Klasse desde las tablas finales RSSRF
            // (West siempre; Oost desde 1896/97): sin esto se cuelan
            // Tweede Klasse, reservas y amistosos de la misma ficha.
            if (cacheNedWest === undefined) cacheNedWest = await fetchHtmlAuto('https://www.rsssf.org/tablesn/nedamahistwest.html').catch(() => '');
            if (cacheNedOost === undefined) cacheNedOost = await fetchHtmlAuto('https://www.rsssf.org/tablesn/nedamahistoost.html').catch(() => '');
            const wl = new Set([
              ...(parseNedTablaClubes(cacheNedWest, saison) ?? []),
              ...(parseNedTablaClubes(cacheNedOost, saison) ?? []),
            ]);
            parsed = parseRsssfNetherlands(html, saison, wl.size ? wl : null);
          } else {
            parsed = parseRsssfSwiss(html, saison);
          }
          // IDs canónicos: expandir catálogo TM por búsqueda antes de resolver.
          await ampliarCatalogoTM(cp, parsed.partidos.flatMap((p) => [p.localNombre, p.visitanteNombre]));
          datos = { partidos: resolver(parsed.partidos), excluidos: parsed.excluidos, fuente: tor.fuente };
          saveCheckpoint(cp);
        } else if (tor.codigo === 'ITAX') {
          const manuales = (PARTIDOS_MANUALES_ITA[saison] ?? []).map((p) => ({
            ...p, ciudad: null, resultadoEntretiempo: null,
          }));
          await ampliarCatalogoTM(cp, manuales.flatMap((p) => [p.localNombre, p.visitanteNombre]));
          datos = { partidos: resolver(manuales), excluidos: 0, fuente: tor.fuente };
          saveCheckpoint(cp);
        } else if (tor.codigo === 'FACR') {
          const html = await fetchHtml(`https://www.rsssf.org/tablese/engcup${saison + 1}.html`);
          const parsed = parseRsssfEngCup(html, saison);
          datos = { partidos: resolver(parsed.partidos), excluidos: parsed.excluidos, fuente: tor.fuente };
        } else if (tor.codigo === 'SCUP') {
          const html = await fetchHtml('https://www.rsssf.org/tabless/scotcuphistfull.html');
          const parsed = parseRsssfScotCup(html, saison);
          datos = { partidos: resolver(parsed.partidos), excluidos: parsed.excluidos, fuente: tor.fuente };
        } else {
          const url = `https://www.rsssf.org/tablesw/wal${saison + 1}.html`;
          const html = await fetchHtml(url);
          const parsed = parseRsssfWelsh(html, saison);
          datos = { partidos: resolver(parsed.partidos), excluidos: parsed.excluidos, fuente: tor.fuente };
        }
      } catch (e) {
        if (e instanceof BlockedError) {
          saveCheckpoint(cp);
          console.error(`\nDETENIDO por bloqueo en extras ${tor.codigo} ${saison}: ${e.message}`);
          process.exit(2);
        }
        console.warn(`  extras ${tor.codigo} ${saison}: sin datos (${e.message})`);
        datos = { partidos: [], excluidos: 0, error: e.message, fuente: tor.fuente };
      }
      cp.extras[tor.codigo][String(saison)] = datos;
      saveCheckpoint(cp);
      console.log(`  extras ${tor.codigo} ${saison}/${saison + 1}: ${datos.partidos.length} partidos, ${datos.excluidos} excluidos`);
      await sleep(1200);
    }
  }
}

// ---------------------------------------------------------------------
// Escritura de salidas
// ---------------------------------------------------------------------

/** Saisons TM vacías/incompletas ya cubiertas por una fuente externa RSSSF/todor66. */
const CUBIERTO_POR_EXTRAS = new Set([
  'FAC:1897', 'FAC:1898',
  ...Array.from({ length: 8 }, (_, i) => `SFA:${1891 + i}`),
  'EFD1:1895', 'EFD1:1896', 'EFD1:1897',
  // Ampliación mundial RSSSF: las saisons TM vacías quedan cubiertas por el
  // intento RSSSF (con partidos o SIN REGISTRO de fechas según la fuente).
  ...Array.from({ length: 11 }, (_, i) => `NL1:${1888 + i}`),
  ...Array.from({ length: 9 }, (_, i) => `ARG1:${1891 + i}`),
  'C1:1897', 'C1:1898',
  'IT1:1898', 'IT1:1899',
]);

/** Edición de la competición del partido: clubes por saison ("1871-72"), Home Championship por temporada; null en amistosos. */
function edicionDe(p) {
  if (p.saison != null) return `${p.saison}-${String((p.saison + 1) % 100).padStart(2, '0')}`;
  if (p.codigoCompeticion === 'BHC') {
    const y = Number(p.fecha.slice(0, 4));
    const mes = Number(p.fecha.slice(5, 7));
    const inicio = mes >= 9 ? y : y - 1;
    return `${inicio}-${String((inicio + 1) % 100).padStart(2, '0')}`;
  }
  return null;
}

function escribirSalidas(cp, desde, hasta, calculado, conflictos, calculadoClubes = null, correccionesClubes = [], clubesMeta = null) {
  const { partidos, acumulado, porComp } = calculado;
  const partidosClubes = calculadoClubes?.partidos ?? [];
  // Partidos canónicos de clubes (incluye los que tocan pendiente_mapeo y
  // por eso quedan fuera del multilateral: se emiten con sinElo:true).
  const partidosClubTodos = clubesMeta?.partidos ?? partidosClubes;
  const calcPorClave = new Map(partidosClubes.map((p) => [p.clavePar, p]));
  const metaClub = (idCanonico) =>
    clubesMeta?.metaDe?.(idCanonico) ?? { tmId: idCanonico > 0 ? idCanonico : null, pendienteMapeo: idCanonico < 0, aliasNombres: [] };
  const conEloDe = (p) => {
    const c = calcPorClave.get(p.clavePar);
    if (c) return c;
    return {
      ...p, sinElo: true, k: null, multiInstancia: null, wLocal: null, wVisitante: null,
      deltaEloLocal: null, deltaEloVisitante: null, eloLocalAntes: null, eloLocalDespues: null,
      eloVisitanteAntes: null, eloVisitanteDespues: null,
    };
  };
  const registro = cp.naciones;
  const nombreClub = (id) => cp.clubes?.[String(id)]?.nombre ?? nombreDe(id, registro);
  const nombreEquipo = (id, clase) => (clase === 'club' ? nombreClub(id) : nombreDe(id, registro));
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // {anio}.json solo por años CON partidos dentro del rango (un año
  // scrapeado sin partidos — ej. 1870-1871 — queda en checkpoints, no
  // genera archivo vacío en la app). Unión selecciones + clubes.
  const aniosSet = new Set();
  for (const p of [...partidos, ...partidosClubTodos]) {
    if (p.anio >= desde && p.anio <= hasta) aniosSet.add(p.anio);
  }
  const aniosConPartidos = [...aniosSet].sort((a, b) => a - b);
  const desdeSalida = aniosConPartidos.length ? aniosConPartidos[0] : desde;
  const resumenAnios = [];
  for (const anio of aniosConPartidos) {
    const delAnio = partidos.filter((p) => p.anio === anio);
    const delAnioClubCalc = partidosClubes.filter((p) => p.anio === anio);
    const delAnioClub = partidosClubTodos.filter((p) => p.anio === anio).map(conEloDe);
    const todosDelAnio = [...delAnio, ...delAnioClub].sort(
      (a, b) =>
        (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0) ||
        String(a.torneo).localeCompare(String(b.torneo), 'es'),
    );
    // matchId global único GLOBAL-AAAA-COMP-XXXX: secuencia por año +
    // competición ordenada por fecha/local/visitante (determinista).
    {
      const contadores = new Map();
      const ordenados = [...todosDelAnio].sort(
        (a, b) =>
          String(a.codigoCompeticion ?? '').localeCompare(String(b.codigoCompeticion ?? '')) ||
          (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0) ||
          a.localId - b.localId ||
          a.visitanteId - b.visitanteId,
      );
      for (const p of ordenados) {
        const codigo = p.codigoCompeticion ?? 'OTR';
        const claveCod = `${anio}|${codigo}`;
        const n = (contadores.get(claveCod) ?? 0) + 1;
        contadores.set(claveCod, n);
        p.codigoCompeticion = codigo;
        p.matchIdGlobal = `GLOBAL-${anio}-${codigo}-${String(n).padStart(4, '0')}`;
      }
    }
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
    delAnioClubCalc.forEach((p) => { idsClubEnAnio.add(p.localId); idsClubEnAnio.add(p.visitanteId); });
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
        local: {
          id: p.localId,
          nombre: nombreEquipo(p.localId, p.clase),
          tmId: p.clase === 'club' ? metaClub(p.localId).tmId : p.localId,
          pendienteMapeo: p.clase === 'club' ? metaClub(p.localId).pendienteMapeo : false,
        },
        visitante: {
          id: p.visitanteId,
          nombre: nombreEquipo(p.visitanteId, p.clase),
          tmId: p.clase === 'club' ? metaClub(p.visitanteId).tmId : p.visitanteId,
          pendienteMapeo: p.clase === 'club' ? metaClub(p.visitanteId).pendienteMapeo : false,
        },
        sinElo: p.sinElo ?? false,
        pendienteMapeo: p.clase === 'club' ? (metaClub(p.localId).pendienteMapeo || metaClub(p.visitanteId).pendienteMapeo) : false,
        golesLocal: p.golesLocal,
        golesVisitante: p.golesVisitante,
        sede: p.sede,
        oficial: p.oficial !== false,
        wLocal: p.wLocal,
        wVisitante: p.wVisitante,
        condicionLocal: p.sede === 'neutral' ? 'N' : 'H',
        condicionVisitante: p.sede === 'neutral' ? 'N' : 'A',
        torneo: p.torneo,
        codigoCompeticion: p.codigoCompeticion ?? null,
        matchIdGlobal: p.matchIdGlobal ?? null,
        edicion: edicionDe(p),
        etapa: p.etapa || null,
        detalle: p.detalle || '',
        estadio: p.estadio ?? detalleDe(p)?.info?.estadio ?? null,
        ciudad: p.ciudad ?? detalleDe(p)?.info?.ciudad ?? null,
        arbitro: p.arbitro ?? detalleDe(p)?.info?.arbitro ?? null,
        asistencia: p.asistencia ?? detalleDe(p)?.info?.asistencia ?? null,
        resultadoEntretiempo: p.resultadoEntretiempo ?? detalleDe(p)?.info?.resultadoEntretiempo ?? null,
        fuente: p.fuente ?? (p.clase === 'club' ? 'Transfermarkt gesamtspielplan' : 'Transfermarkt spielplan'),
        discrepanciaFuentes: p.discrepanciaFuentes ?? false,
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
        alineaciones: detalleDe(p)?.alineaciones ?? [],
        sin_datos: !detalleDe(p)?.alineaciones,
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

  // Pendientes de mapeo (sin tm_id): partidos registrados pero fuera del
  // multilateral y del ranking (ver construirMapaCanonicoClubes).
  const conteoPend = new Map();
  for (const p of partidosClubTodos) {
    for (const id of [p.localId, p.visitanteId]) {
      if (metaClub(id).pendienteMapeo) conteoPend.set(id, (conteoPend.get(id) ?? 0) + 1);
    }
  }
  const pendientesMapeo = [...conteoPend.entries()]
    .map(([id, pj]) => ({ idInterno: id, nombre: nombreClub(id), tmId: null, pendienteMapeo: true, partidos: pj }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

  // clubes_global.json: serie por club (formato equivalente al de
  // selecciones, pool separado). Solo si hay torneos de clubes cargados.
  if (calculadoClubes && partidosClubes.length > 0) {
    const clubesGlobal = [...calculadoClubes.acumulado.values()]
      .sort((a, b) => a.id - b.id)
      .map((f) => {
        const eloPorAnio = [...f.eloPorAnio.values()].sort((a, b) => a.anio - b.anio);
        return {
          clubId: f.id,
          tmId: metaClub(f.id).tmId,
          aliasNombres: metaClub(f.id).aliasNombres,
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
    // Clubes sin tm_id resoluble (pendiente_mapeo): NO entran al ranking ni
    // al multilateral; quedan registrados con su identidad interna estable.
    fs.writeFileSync(
      path.join(OUT_DIR, 'clubes_global.json'),
      JSON.stringify(
        { sistemaElo: ELO_VERSION, desde: desdeSalida, hasta, clubes: clubesGlobal, pendientesMapeo },
        null,
        2,
      ) + '\n',
    );
    // clubes_map.json: mapeo centralizado nombre normalizado -> tm_id
    // canónico (auditoría de mezcla de fuentes; no se embebe en la app).
    const clubesMapArchivo = {
      descripcion: 'Canonicalizacion de clubes 1871-1899: id canonico = tm_id de Transfermarkt; sin resolucion = pendiente_mapeo (idInterno estable, fuera del ELO/ranking).',
      canonicos: clubesGlobal.map((c) => ({ tmId: c.tmId, nombre: c.nombre, aliasNombres: c.aliasNombres })),
      gruposFusionados: clubesMeta?.mapaCanonico?.aliasGrupos ?? [],
      pendientesMapeo,
    };
    fs.writeFileSync(path.join(OUT_DIR, 'clubes_map.json'), JSON.stringify(clubesMapArchivo, null, 2) + '\n');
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
    'Partidos anteriores al primer oficial que TM publique se marcan oficial:false y aplican W atenuado: ganador 0.75, perdedor 0.25, empate 0.5/0.5. Los USA-Canadá 1885/1886 de RSSSF también van oficial:false (RSSSF los marca "Not Official").',
    'TM lista los cruces británicos como "Partidos amistosos" (K20), sin instancia; las alineaciones salen de la pagina de formacion (aufstellung) de TM cuando existe y alimentan la pestana Jugadores de ese ano. Los cruces entre Inglaterra, Escocia, Gales e Irlanda desde 1884 son el British Home Championship: se rotulan con ese nombre pero conservan K20 para no alterar la serie de selecciones.',
    'Torneos de clubes TM (FA Cup, SFA Cup, First Division, Scottish Football League): multilateral propio suma cero con K30 e instancia, clase club en los partidos; no mezclan con el ELO de selecciones. Las fechas de TM con el año corrido por un dígito (|año−saison|<=12) se corrigen y quedan en correcciones (ej. FA Cup 1889/90: 15/02/1880 -> 15/02/1890; SC1 1890/91: 1980 -> 1990).',
    'Fuentes externas sin TM: Football Alliance 1889-92 desde todor66 (validada contra los totales de RSSSF) y Welsh Cup 1877-1899 desde RSSSF (solo partidos con fecha exacta y marcador; los excluidos quedan en coberturaParcial). Mismo pool de clubes, K30.',
    'SIN REGISTRO (ver sinRegistro): combinaciones sin datos verificables con fecha exacta en TM/RSSSF para 1871-1899 — Welsh Cup e Irish Cup en TM (pre-1900 vacío), Irish Cup completa (RSSSF solo trae semis/finales sin fechas de rondas previas), Southern/Northern/Midland League y segundas divisiones inglesas/escocesas (TM sin partidos pre-1900). No se inventan.',
    'ELO v2.0: factor de goles con tope gd=4 (máx ×2.0); penales W 0.75/0.25 y prórroga W 0.85/0.15 cuando TM lo marca en el detalle (pre-1900 casi no hay casos: no existían las definiciones por penales).',
    'matchIdGlobal GLOBAL-AAAA-COMP-XXXX único por partido (los replays/desempates son partidos distintos). Alineaciones de clubes: sin_datos=true salvo descarga explícita (--alineaciones --detalles-clubes); TM suele no publicarlas en esta época.',
    'Canonicalizacion de clubes (auditoria TM+RSSSF/todor66): un id canonico por club = tm_id de Transfermarkt (los ids TM duplicados por nombre se fusionan como alias, ver clubesMap.gruposDuplicadosFusionados y clubes_map.json). Sin tm_id resoluble: pendiente_mapeo=true con idInterno estable — sus partidos quedan en el JSON (sinElo:true) pero fuera del multilateral y del ranking, sin inventar tm_id. Si TM y una fuente secundaria traen el mismo partido con distinto marcador/fecha, manda TM y el partido queda discrepanciaFuentes:true.',
    'Verificacion mundial 1871-1899 en TM (2026-12-16): fuera del Reino Unido, TM no tiene datos de partidos pre-1900 en ninguna competición existente en el rango (Eredivisie/KNVB Beker, Bélgica, Suiza, Italia, Argentina, Irish League: gesamtspielplan vacio o caido a la temporada actual, con sanity OK en temporadas modernas) ni en selecciones continentales (debuts reales post-1900). Todo quedo SIN REGISTRO documentado; la base 1871-1899 es Reino Unido + EE.UU./Canada porque es lo unico que existia con registro.',
    'El orden cronológico sale de las fechas publicadas por la fuente; si una fuente corrige una fecha, recalcular con --recalcular.',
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
      [...TORNEOS_CLUBES, ...TORNEOS_EXTRAS.filter((t) => t.codigo !== 'WALC')].map((t) => [
        t.codigo,
        {
          nombre: t.nombre,
          temporadas: Object.keys(cp.torneosClubes?.[t.codigo] ?? cp.extras?.[t.codigo] ?? {}).map(Number).sort((a, b) => a - b),
          partidos: partidosClubTodos.filter(
            (p) =>
              p.codigoCompeticion === t.codigo ||
              (t.codigo === 'FAC' && p.codigoCompeticion === 'FACR') ||
              (t.codigo === 'SFA' && p.codigoCompeticion === 'SCUP') ||
              (t.codigo === 'EFD1' && p.codigoCompeticion === 'FL1X') ||
              (t.codigo === 'WALE' && p.codigoCompeticion === 'WALC') ||
              (t.codigo === 'NL1' && p.codigoCompeticion === 'NEDX') ||
              (t.codigo === 'ARG1' && p.codigoCompeticion === 'ARGX') ||
              (t.codigo === 'C1' && p.codigoCompeticion === 'SUIX') ||
              (t.codigo === 'IT1' && p.codigoCompeticion === 'ITAX'),
          ).length,
        },
      ]),
    ),
    // La Welsh Cup de RSSSF va con código WALC (fuente externa) para no
    // pisar al WALE de TM, que quedó vacío (ver sinRegistro).
    torneosExtras: Object.fromEntries(
      TORNEOS_EXTRAS.map((t) => [
        t.codigo,
        {
          nombre: t.nombre,
          fuente: t.fuente,
          temporadas: Object.keys(cp.extras?.[t.codigo] ?? {}).map(Number).sort((a, b) => a - b),
          partidos: partidosClubTodos.filter((p) => p.codigoCompeticion === t.codigo).length,
        },
      ]),
    ),
    // Canonicalizacion de clubes (auditoria de mezcla de fuentes): tm_id
    // unico por club; pendientes sin tm_id fuera del ELO y del ranking.
    // Detalle completo en clubes_map.json.
    clubesMap: {
      canonicosConElo: calculadoClubes ? calculadoClubes.acumulado.size : 0,
      pendientesMapeo: pendientesMapeo.length,
      partidosSinElo: partidosClubTodos.filter((p) => clubesMeta?.pendientesSet?.has(p.localId) || clubesMeta?.pendientesSet?.has(p.visitanteId)).length,
      gruposDuplicadosFusionados: clubesMeta?.mapaCanonico?.aliasGrupos ?? [],
      pendientes: pendientesMapeo,
    },
    sinRegistro: [
      // Saisons TM scrapeadas que devolvieron 0 partidos (página sin datos
      // para esa temporada pre-1900): no se inventa ninguno.
      ...TORNEOS_CLUBES.flatMap((t) =>
        Object.entries(cp.torneosClubes?.[t.codigo] ?? {})
          .filter(([saison, datos]) => (datos.partidos ?? []).length === 0 && !CUBIERTO_POR_EXTRAS.has(`${t.codigo}:${saison}`))
          .map(([saison]) => ({
            competicion: t.nombre,
            codigo: t.codigo,
            edicion: `${saison}-${String((Number(saison) + 1) % 100).padStart(2, '0')}`,
            motivo: `SIN REGISTRO EN TRANSFERMARKT - ${t.codigo} saison ${saison} sin partidos jugados (verificado)`,
            fuente: 'Transfermarkt gesamtspielplan',
          })),
      ),
      {
        competicion: 'Welsh Cup 1897-1899',
        codigo: 'WALC',
        edicion: '1897-98 y 1898-99',
        motivo: 'SIN REGISTRO CON FECHA EXACTA - RSSSF wal1898/wal1899 cambia de formato (fases por divisiones sin fechas en la mayoría de los partidos): no se inventan fechas',
        fuente: 'RSSSF wal1898.html / wal1899.html',
      },
      {
        competicion: 'Irish Cup (completa)',
        codigo: 'NIRC',
        edicion: '1880-81 a 1898-99',
        motivo: 'SIN REGISTRO COMPLETO - TM sin datos pre-1900; RSSSF solo publica semifinales/finales (la mayoría sin fecha) y las ediciones de Wikipedia son parciales sin fechas de rondas previas: no se inventan fechas',
        fuente: 'Transfermarkt NIRC (vacío pre-1900), RSSSF nilcuphistsemi (solo semis/finales)',
      },
      {
        competicion: 'Football Alliance / Southern League / Northern League / Midland League / segundas divisiones',
        codigo: 'VARIAS',
        edicion: '1889-1899',
        motivo: 'SIN REGISTRO EN TRANSFERMARKT para Football Alliance (se carga por todor66/RSSSF), Southern League, Northern League, Midland League y GB2/SC2 pre-1900 (gesamtspielplan vacío verificado): no se inventan',
        fuente: 'Transfermarkt (sin competición/datos pre-1900)',
      },
      {
        competicion: 'Verificación mundial en TM (NL1/NLP/BE1/C1/IT1/ARG1/NIR1)',
        codigo: 'MUNDIAL-TM',
        edicion: '1888-1899',
        motivo: 'SIN REGISTRO EN TRANSFERMARKT (verificado 2026-12-16 por gesamtspielplan con sanity OK en temporadas modernas): Eredivisie NL1 1888-1898 sin partidos, KNVB Beker NLP 1898 sin partidos, Bélgica BE1 1895-1898 sin partidos, Suiza C1 1897-1898 sin partidos, Italia IT1 1898-1899 sin partidos, Argentina ARG1 1891-1899 sin partidos por saison_id, Irish League NIR1 1890-1898 sin partidos. Cada saison intentada quedó registrada en el checkpoint; no se inventan datos',
        fuente: 'Transfermarkt gesamtspielplan NL1/NLP/BE1/C1/IT1/ARG1/NIR1 (sondas 2026-12-16)',
      },
      {
        competicion: 'Torneos regionales alemanes / Bohemia (Mistrovství Čech)',
        codigo: 'DE-CZ',
        edicion: '1891-1899',
        motivo: 'SIN REGISTRO EN TRANSFERMARKT: TM no tiene wettbewerb para los campeonatos regionales alemanes (BDF/DFuCB/VDB de Berlín y Hamburgo, 1891-99) ni para el Mistrovství Čech bohemio (1896-99, la Czech Cup de TM desciende del Charity Cup de 1906). RSSSF solo publica tablas/finales sin fechas por partido: no se inventan',
        fuente: 'Transfermarkt (sin competición pre-1900 para estos torneos), RSSSF duit18921902/tsjechamp (solo tablas)',
      },
      {
        competicion: 'Selecciones fuera del Reino Unido (pre-1900)',
        codigo: 'SEL-MUNDO',
        edicion: '1872-1899',
        motivo: 'SIN REGISTRO: verificado en TM que ninguna selección continental/sudamericana jugó un internacional antes de 1900 (spielplan 1899 de Francia, Bélgica, Países Bajos, Dinamarca, Alemania, Suiza, Italia, España, Argentina y Uruguay = 0 partidos; sus debuts reales son 1902-1920). El universo 1872-1899 es Inglaterra, Escocia, Gales, Irlanda, EE. UU. y Canadá',
        fuente: 'Transfermarkt spielplan de selecciones (sondas saison_id/1899, 2026-12-16)',
      },
    ],
    coberturaParcial: TORNEOS_EXTRAS.flatMap((t) =>
      Object.entries(cp.extras?.[t.codigo] ?? {})
        .filter(([, datos]) => (datos.excluidos ?? 0) > 0 || (datos.faltantes ?? []).length > 0 || (datos.discrepancias ?? 0) > 0)
        .map(([saison, datos]) => ({
          competicion: t.nombre,
          codigo: t.codigo,
          edicion: `${saison}-${String((Number(saison) + 1) % 100).padStart(2, '0')}`,
          cargados: (datos.partidos ?? []).length,
          excluidosSinFechaExactaOMarcador: datos.excluidos ?? 0,
          duplicadosOAnuladosExcluidos: t.codigo === 'FALL' ? datos.excluidos ?? 0 : undefined,
          marcadoresCorregidosPorMatriz: datos.discrepancias ?? 0,
          faltantesSinFechaEnFuente: datos.faltantes ?? [],
          fuente: datos.fuente ?? t.fuente,
        })),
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
  const out = { from: 1872, to: null, recalcular: false, seedIds: null, alineaciones: false, clubes: false, soloComp: null, extras: false, detallesClubes: false, skipSelScrape: false };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--from') out.from = parseInt(args[++i], 10);
    else if (args[i] === '--to') out.to = parseInt(args[++i], 10);
    else if (args[i] === '--recalcular') out.recalcular = true;
    else if (args[i] === '--alineaciones') out.alineaciones = true;
    else if (args[i] === '--clubes') out.clubes = true;
    else if (args[i] === '--extras') out.extras = true;
    else if (args[i] === '--detalles-clubes') out.detallesClubes = true;
    else if (args[i] === '--skip-sel-scrape') out.skipSelScrape = true;
    else if (args[i] === '--solo-comp') {
      out.soloComp = new Set(String(args[++i]).split(',').map((s) => s.trim().toUpperCase()).filter(Boolean));
    }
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
  const { from, to, recalcular, seedIds, alineaciones, clubes: clubesFlag, soloComp, extras: extrasFlag, detallesClubes, skipSelScrape } = parseArgs();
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

  if (!recalcular && !skipSelScrape) {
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
      if (soloComp && !soloComp.has(tor.codigo)) continue;
      const desdeSaison = Math.max(tor.desdeSaison, from - 1);
      // saisonExtraFinal: ediciones de un solo año calendario (ej. el
      // Campeonato Italiano 1899 se pide con saison_id/1899, fuera del
      // rango saison <= to-1 de las ligas que cruzan el cambio de año).
      const hastaSaison = Math.max(to - 1, tor.saisonExtraFinal ?? -Infinity);
      for (let saison = desdeSaison; saison <= hastaSaison; saison++) {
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
          `  ${tor.codigo} ${saison}/${saison + 1}: ${datos.partidos.length} partidos jugados, ${datos.sinJugar} sin jugar, ${datos.correcciones.length} fecha(s) corregida(s)${datos.externos ? `, ${datos.externos} fila(s) fuera de saison descartada(s)` : ''}`,
        );
        await delay();
      }
    }
  }

  // Fuentes externas sin TM (Football Alliance todor66, Welsh Cup RSSSF).
  if (extrasFlag) {
    await scrapeExtras(cp, from, to);
    saveCheckpoint(cp);
  }

  // Alineaciones (aufstellung) + info del partido: por defecto solo
  // selecciones (TM las publica para los internacionales 1872-1899);
  // los clubes quedan sin_datos salvo --detalles-clubes explícito.
  if (alineaciones) {
    const previos = [
      ...canonicalizar(cp, desdeCalculo, to).partidos,
      ...(detallesClubes ? canonicalizarClubes(cp).partidos : []),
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
  const canonClubes = canonicalizarClubes(cp);
  const { partidos: partidosClubesCanon, correcciones: correccionesClubes } = canonClubes;
  const calculadoClubes =
    partidosClubesCanon.length > 0 ? calcularMultilateral(partidosClubesCanon, canonClubes.pendientesSet) : null;
  if (calculadoClubes) {
    console.log(
      `  clubes: ${canonClubes.mapaCanonico.pendientes.length} pendiente_mapeo (sin tm_id, fuera del ELO), ${calculadoClubes.excluidosElo} partidos sin ELO, ${canonClubes.mapaCanonico.aliasGrupos.length} grupo(s) TM fusionado(s)`,
    );
  }
  if (correccionesClubes.length > 0) {
    console.warn(`\n${correccionesClubes.length} fecha(s) de clubes corregida(s) por ventana de temporada:`);
    for (const c of correccionesClubes) console.warn(`  ${c}`);
  }
  // La salida cubre el rango pedido; el cálculo corrió desde desdeCalculo.
  escribirSalidas(cp, from, to, calculado, conflictos, calculadoClubes, correccionesClubes, canonClubes);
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
  factorGoles,
  canonicalizar,
  canonicalizarClubes,
  calcularMultilateral,
  nombreTorneoMostrado,
  parseMatchInfo,
  parseTodorAlliance,
  parseRsssfWelsh,
  parseWikipediaAllianceMatrix,
  fusionarAlliance,
  normClub,
  parseRsssfEngCup,
  parseRsssfScotCup,
  parseRsssfArgentina,
  parseRsssfNetherlands,
  parseRsssfSwiss,
  parseNedTablaClubes,
  parseTodorAlliance: parseTodorAlliance,
  parseTodorMatriz,
};
