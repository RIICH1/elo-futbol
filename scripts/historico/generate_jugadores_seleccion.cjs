#!/usr/bin/env node
/**
 * generate_jugadores_seleccion.cjs
 *
 * Extrae alineaciones y eventos desde los `spielbericht` de Transfermarkt
 * para los partidos ya calculados de una selección (salida de
 * generate_seleccion_argentina.cjs), empezando por una muestra: los últimos
 * N partidos (default 50). Correr por tandas hacia atrás con --offset.
 *
 * Uso:
 *   node generate_jugadores_seleccion.cjs --id 3437 --slug argentinien --nombre Argentina [--count 50] [--offset 0]
 *
 * Salida: public/historico/seleccion_jugadores/{id}.json
 *   { seleccionId, nombre, partidos: [{fecha, rival, rivalId, condicion, torneo, instancia,
 *     berichtId, alineacionPropia:[...], alineacionRival:[...]}],
 *     jugadores: [agregado solo de la selección propia] }
 *
 * Checkpoint por bericht en checkpoint/jugadores_{id}.json (reanuda solo).
 * Delays de 2,5–4 s; ante 403/429/captcha guarda y se detiene (exit 2).
 */

const fs = require('fs');
const path = require('path');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const BASE = 'https://www.transfermarkt.com.ar';
const ROOT = path.join(__dirname, '..', '..');

function parseArgs() {
  const args = process.argv.slice(2);
  const out = { id: 3437, slug: 'argentinien', nombre: 'Argentina', count: 50, offset: 0 };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--id') out.id = parseInt(args[++i], 10);
    else if (args[i] === '--slug') out.slug = args[++i];
    else if (args[i] === '--nombre') out.nombre = args[++i];
    else if (args[i] === '--count') out.count = parseInt(args[++i], 10);
    else if (args[i] === '--offset') out.offset = parseInt(args[++i], 10);
  }
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const delay = () => sleep(2500 + Math.floor(Math.random() * 1500));
const strip = (s) =>
  s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

class BlockedError extends Error {}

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
  if (/captcha|are you a robot|bitte bestätigen|unusual traffic/i.test(html)) {
    throw new BlockedError(`posible captcha en ${url}`);
  }
  if (/error/i.test(title) && !/informe del partido|plan de encuentros/i.test(title)) {
    throw new BlockedError(`posible bloqueo en ${url} (title: ${title})`);
  }
  return html;
}

const POS_CODE_CLAVE = {
  POR: 'Portero',
  LIB: 'Líbero',
  CEN: 'Defensa central',
  LI: 'Lateral izquierdo',
  LD: 'Lateral derecho',
  DM: 'Mediocentro defensivo',
  PIV: 'Pivote',
  MC: 'Mediocentro',
  MI: 'Interior izquierdo',
  MD: 'Interior derecho',
  MO: 'Mediocentro ofensivo',
  MCO: 'Mediocentro ofensivo',
  OM: 'Mediocentro ofensivo',
  EX: 'Extremo',
  DE: 'Delantero',
  DC: 'Delantero centro',
  SS: 'Segundo delantero',
  CA: 'Delantero',
};

/** Banda de posición según `top%` en el dibujo de la formación. */
function posicionPorBanda(topPct) {
  if (topPct >= 72) return 'Portero';
  if (topPct >= 52) return 'Defensa';
  if (topPct >= 28) return 'Mediocampista';
  return 'Delantero';
}

/** Mapa "fecha|rival" -> berichtId desde la página spielplan de una temporada. */
function parseBerichtIds(html) {
  const out = new Map();
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => m[1]);
  for (const row of rows) {
    const fechaM = row.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    const berichtM = row.match(/spielbericht\/(\d+)/);
    const oppM = row.match(/<a[^>]+href="[^"]*\/startseite\/verein\/(\d+)[^"]*"[^>]*>([^<]+)<\/a>/);
    if (!fechaM || !berichtM || !oppM) continue;
    const fecha = `${fechaM[3]}-${fechaM[2].padStart(2, '0')}-${fechaM[1].padStart(2, '0')}`;
    out.set(`${fecha}|${oppM[2].trim()}`, Number(berichtM[1]));
  }
  return out;
}

function contarIconos(chunk) {
  const count = (re) => (chunk.match(re) || []).length;
  return {
    goles: count(/icon-tor-formation/g) + count(/icon-tor-eigentor-formation/g),
    amarillas: count(/icon-gelbekarte-formation/g),
    rojas: count(/icon-rotekarte-formation/g) + count(/icon-gelbrotekarte-formation/g),
    salio: count(/icon-auswechslung-formation/g),
    entro: count(/icon-einwechslung-formation/g),
  };
}

/**
 * Parsea un spielbericht. Devuelve {local:[...], visitante:[...]} con
 * jugadores {tmId, nombre, posicion, rol, goles, amarillas, rojas} por lado
 * (orden de las canchas: primera = equipo local, segunda = visitante).
 */
function parseSpielbericht(html) {
  // Segmento de alineaciones: desde la primera cancha hasta el nav de cambios.
  const pitchStarts = [...html.matchAll(/spielfeld_klein\.png/g)].map((m) => m.index);
  if (pitchStarts.length === 0) return { local: [], visitante: [] };
  const segStart = pitchStarts[0];
  const segEnd = html.indexOf('Cambios', pitchStarts[pitchStarts.length - 1]);
  const seg = html.slice(segStart, segEnd > 0 ? segEnd : segStart + 120000);

  // Canchas: cada una termina donde empieza el banquillo de ese equipo.
  const benchIdx = [...seg.matchAll(/aufstellung-ersatzbank-box/g)].map((m) => m.index);

  function parsePitch(from, to) {
    const chunkSeg = seg.slice(from, to);
    const out = [];
    const re = /formation-player-container" style="top: ([\d.]+)%;[^>]*>([\s\S]*?)(?=formation-player-container"|aufstellung-ersatzbank-box|$)/g;
    let m;
    while ((m = re.exec(chunkSeg)) !== null) {
      const body = m[2];
      const link = body.match(/href="\/[^"/]+\/profil\/spieler\/(\d+)"[^>]*>([^<]+)<\/a>/);
      if (!link) continue;
      const ev = contarIconos(body);
      out.push({
        tmId: Number(link[1]),
        nombre: link[2].trim(),
        posicion: posicionPorBanda(Number(m[1])),
        rol: 'titular',
        goles: ev.goles,
        amarillas: ev.amarillas,
        rojas: ev.rojas,
        salio: ev.salio > 0,
        entro: false,
      });
    }
    return out;
  }

  function parseBench(from, to) {
    const chunkSeg = seg.slice(from, to);
    const out = [];
    const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    let m;
    while ((m = rowRe.exec(chunkSeg)) !== null) {
      const row = m[1];
      const link = row.match(/<a[^>]+href="[^"]*\/profil\/spieler\/(\d+)"[^>]*>([^<]+)<\/a>/);
      if (!link) continue;
      const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => strip(c[1]));
      const code = cells[cells.length - 1] || '';
      const ev = contarIconos(row);
      out.push({
        tmId: Number(link[1]),
        nombre: link[2].trim(),
        posicion: POS_CODE_CLAVE[code] || code || null,
        rol: 'suplente',
        goles: ev.goles,
        amarillas: ev.amarillas,
        rojas: ev.rojas,
        salio: false,
        entro: ev.entro > 0,
      });
    }
    return out;
  }

  const localPitchEnd = benchIdx.length > 0 ? benchIdx[0] : seg.length;
  const local = parsePitch(0, localPitchEnd);
  // Ojo: índices relativos al segmento `seg`, no al HTML completo.
  const segPitchStarts = [...seg.matchAll(/spielfeld_klein\.png/g)].map((m) => m.index);
  const visitantePitchStart =
    segPitchStarts.length > 1 ? Math.max(0, segPitchStarts[1] - 400) : localPitchEnd;
  const visitante = parsePitch(visitantePitchStart, seg.length);

  // Banquillos: tabla tras cada cancha (orden: local, visitante).
  if (benchIdx.length >= 1) {
    const b0 = parseBench(benchIdx[0], benchIdx.length > 1 ? benchIdx[1] : seg.length);
    local.push(...b0);
  }
  if (benchIdx.length >= 2) {
    const b1 = parseBench(benchIdx[1], seg.length);
    visitante.push(...b1);
  }

  return { local, visitante };
}

/**
 * Cronología del partido desde las secciones sb-tore / sb-wechsel /
 * sb-karten del spielbericht. El minuto no viene en texto (es un sprite
 * de reloj), así que los eventos quedan en el orden del HTML por tipo.
 * También captura retratos (portrait/small -> medium) de los jugadores
 * que aparecen en la cronología.
 */
function parseEventos(html) {
  const eventos = [];
  const retratos = {};
  const secciones = [
    ['sb-tore', 'gol'],
    ['sb-wechsel', 'cambio'],
    ['sb-karten', 'tarjeta'],
    ['sb-elfmeterscheissen', 'penaltis'],
  ];
  for (const [secId, tipo] of secciones) {
    const secIdx = html.indexOf(`id="${secId}"`);
    if (secIdx < 0) continue;
    let segEnd = html.length;
    const h2 = html.indexOf('<h2', secIdx + 10);
    if (h2 > secIdx) segEnd = h2;
    const seg = html.slice(secIdx, segEnd);
    const liRe = /<li class="sb-aktion-(heim|gast)">([\s\S]*?)<\/li>/g;
    let m;
    while ((m = liRe.exec(seg)) !== null) {
      const body = m[2];
      const link =
        body.match(/href="\/[^"/]+\/leistungsdatendetails\/spieler\/(\d+)[^"]*"[^>]*>([^<]+)<\/a>/) ||
        body.match(/href="\/[^"/]+\/profil\/spieler\/(\d+)"[^>]*>(?:<img[^>]*>)?\s*([^<]+)<\/a>/) ||
        body.match(/href="\/[^"/]+\/profil\/spieler\/(\d+)"[^>]*>([^<]+)<\/a>/);
      const img = body.match(/portrait\/small\/(\d+)-(\d+)\.jpg/);
      const descM = body.match(/sb-aktion-aktion">([\s\S]*?)<\/div>/);
      const scoreM = body.match(/sb-aktion-spielstand"><b>([^<]+)<\/b>/);
      const tmId = link ? Number(link[1]) : img ? Number(img[1]) : null;
      if (img && tmId) {
        retratos[tmId] = `https://img.a.transfermarkt.technology/portrait/medium/${img[1]}-${img[2]}.jpg`;
      }
      eventos.push({
        tipo,
        lado: m[1] === 'heim' ? 'local' : 'visitante',
        tmId,
        jugador: link ? link[2].trim() : '',
        descripcion: descM ? strip(descM[1]) : '',
        marcador: scoreM ? scoreM[1].trim() : null,
      });
    }
  }
  return { eventos, retratos };
}

function main() {
  const { id, slug, nombre, count, offset } = parseArgs();
  const srcFile = path.join(ROOT, 'public', 'historico', 'selecciones_elo', `${id}.json`);
  const outDir = path.join(ROOT, 'public', 'historico', 'seleccion_jugadores');
  const outFile = path.join(outDir, `${id}.json`);
  const cpFile = path.join(__dirname, 'checkpoint', `jugadores_${id}_v2.json`);

  const src = JSON.parse(fs.readFileSync(srcFile, 'utf8'));
  const todos = [...(src.partidos || [])].sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
  const muestra = todos.slice(offset, offset + count);
  console.log(`${nombre} (${id}): muestra ${muestra.length} partidos (offset ${offset})`);

  let cp = { seleccionId: id, done: {} };
  try {
    if (fs.existsSync(cpFile)) cp = JSON.parse(fs.readFileSync(cpFile, 'utf8'));
    if (cp.seleccionId !== id) cp = { seleccionId: id, done: {} };
  } catch (e) {
    console.warn('checkpoint ilegible, arrancando de cero:', e.message);
  }
  const saveCp = () => {
    fs.mkdirSync(path.dirname(cpFile), { recursive: true });
    fs.writeFileSync(cpFile, JSON.stringify(cp, null, 1));
  };

  return (async () => {
    // 1) berichtIds por temporada necesaria.
    const anios = [...new Set(muestra.map((p) => Number(p.fecha.slice(0, 4))))].sort((a, b) => a - b);
    const berichtPorPartido = new Map();
    for (const anio of anios) {
      const url = `${BASE}/${slug}/spielplan/verein/${id}/saison_id/${anio}`;
      try {
        const html = await fetchHtml(url);
        const mapa = parseBerichtIds(html);
        for (const [k, v] of mapa) berichtPorPartido.set(k, v);
        console.log(`  spielplan ${anio}: ${mapa.size} reportes mapeados`);
      } catch (e) {
        if (e instanceof BlockedError) {
          saveCp();
          console.error(`DETENIDO por bloqueo en spielplan ${anio}: ${e.message}`);
          process.exit(2);
        }
        console.warn(`  spielplan ${anio}: error (${e.message}), se sigue sin mapa de esa temporada`);
      }
      await delay();
    }

    // 2) Un spielbericht por partido de la muestra.
    const partidosOut = [];
    for (const p of muestra) {
      const key = `${p.fecha}|${p.rival}`;
      const berichtId = berichtPorPartido.get(key) || null;
      let parsed = berichtId ? cp.done[String(berichtId)] : undefined;
      if (!parsed) {
        if (!berichtId) {
          console.warn(`  ${key}: sin berichtId en spielplan, se saltea`);
          parsed = { local: [], visitante: [], berichtId: null };
        } else {
          try {
            const html = await fetchHtml(`${BASE}/spielbericht/index/spielbericht/${berichtId}`);
            parsed = { ...parseSpielbericht(html), ...parseEventos(html), berichtId };
          } catch (e) {
            if (e instanceof BlockedError) {
              saveCp();
              console.error(`DETENIDO por bloqueo en bericht ${berichtId} (${key}): ${e.message}`);
              process.exit(2);
            }
            console.warn(`  ${key}: error (${e.message}), se saltea`);
            parsed = { local: [], visitante: [], berichtId };
          }
          cp.done[String(berichtId)] = parsed;
          saveCp();
          await delay();
        }
      }
      const esLocal = p.condicion === 'H';
      const retratos = parsed.retratos || {};
      const conFoto = (lista) =>
        (lista || []).map((j) => ({ ...j, foto: j.tmId ? retratos[j.tmId] || null : null }));
      const eventos = (parsed.eventos || []).map((e) => ({
        ...e,
        lado:
          (p.condicion === 'A' && e.lado === 'visitante') ||
          (p.condicion !== 'A' && e.lado === 'local')
            ? 'propia'
            : 'rival',
      }));
      partidosOut.push({
        fecha: p.fecha,
        rival: p.rival,
        rivalId: p.rivalId ?? null,
        condicion: p.condicion,
        torneo: p.torneo,
        instancia: p.etapa || null,
        berichtId: parsed.berichtId ?? null,
        // TM no publica estadísticas del partido en el spielbericht.
        estadisticas: null,
        eventos,
        alineacionPropia: conFoto(esLocal ? parsed.local : parsed.visitante),
        alineacionRival: conFoto(esLocal ? parsed.visitante : parsed.local),
      });
      const nPropia = partidosOut[partidosOut.length - 1].alineacionPropia.length;
      console.log(`  ${key}: bericht ${berichtId || '—'} · propia ${nPropia} jugadores`);
    }

    // 3) Agregado de jugadores propios.
    const agg = new Map();
    for (const partido of partidosOut) {
      for (const j of partido.alineacionPropia) {
        const key = j.tmId ? `tm:${j.tmId}` : `n:${j.nombre}`;
        if (!agg.has(key)) {
          agg.set(key, {
            tmId: j.tmId || null,
            nombre: j.nombre,
            posicion: j.posicion,
            foto: j.foto || null,
            partidos: 0,
            titularidades: 0,
            suplencias: 0,
            goles: 0,
            amarillas: 0,
            rojas: 0,
          });
        }
        const a = agg.get(key);
        if (!a.foto && j.foto) a.foto = j.foto;
        if (j.nombre.length > a.nombre.length) a.nombre = j.nombre;
        if (!a.posicion && j.posicion) a.posicion = j.posicion;
        a.partidos++;
        if (j.rol === 'titular') a.titularidades++;
        else a.suplencias++;
        a.goles += j.goles || 0;
        a.amarillas += j.amarillas || 0;
        a.rojas += j.rojas || 0;
      }
    }

    const out = {
      seleccionId: id,
      nombre,
      muestra: { offset, cantidad: muestra.length, partidosConAlineacion: partidosOut.filter((x) => x.alineacionPropia.length > 0).length },
      jugadores: [...agg.values()].sort((a, b) => b.partidos - a.partidos || a.nombre.localeCompare(b.nombre, 'es')),
      partidos: partidosOut.reverse(),
    };
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(outFile, JSON.stringify(out, null, 2) + '\n');
    console.log(`\nEscrito ${outFile}: ${out.jugadores.length} jugadores, ${out.muestra.partidosConAlineacion}/${muestra.length} partidos con alineación`);
  })();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
