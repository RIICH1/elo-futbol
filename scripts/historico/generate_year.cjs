#!/usr/bin/env node
/**
 * generate_year.cjs
 *
 * Procesa UN año completo de la Liga Argentina de forma independiente.
 * Genera scripts/historico/data/{anio}.json con equipos, torneos, jugadores.
 *
 * Uso:
 *   node scripts/historico/generate_year.cjs 2024
 *   node scripts/historico/generate_year.cjs 2024 --force
 */

const fs = require('fs');
const path = require('path');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const BASE = 'https://www.transfermarkt.com.ar';
const DELAY_MS = 2000;
const K = 32;
const BASE_ELO = 0;
const ELO_MIN = -5000;
const ELO_MAX = 5000;

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const args = process.argv.slice(2);
const year = parseInt(args[0], 10);
const force = args.includes('--force');

if (isNaN(year)) { console.error('Uso: generate_year.cjs <anio> [--force]'); process.exit(1); }

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
async function fetchHtml(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'es-AR,es;q=0.9,en;q=0.8' } });
  if (res.status === 403 || res.status === 429) throw new Error('BLOCKED ' + res.status);
  if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + url);
  const text = await res.text();
  if (/captcha|verify you are human/i.test(text)) throw new Error('BLOCKED captcha');
  return text;
}

function slugify(name) { return name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

function parseStandings(html) {
  const tableMatch = html.match(/<table[^>]*class="[^"]*items[^"]*"[^>]*>([\s\S]*?)<\/table>/i);
  if (!tableMatch) return [];
  const rows = [...tableMatch[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(m => m[1]);
  const out = [];
  for (const row of rows) {
    const clubMatch = row.match(/href="([^"]*\/verein\/(\d+)[^"]*)"[^>]*>([^<]+)<\/a>/);
    if (!clubMatch) continue;
    const team = clubMatch[3].trim();
    const clubId = clubMatch[2];
    const slugMatch = clubMatch[1].match(/^\/([^/]+)\//);
    const slug = slugMatch ? slugMatch[1] : slugify(team);
    const escudoMatch = row.match(/src="(https:\/\/img\.a\.transfermarkt\.technology\/wappen\/[^"]+)"/);
    const escudo = escudoMatch ? escudoMatch[1] : '';
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(m => m[1].replace(/<[^>]+>/g, '').trim()).filter(c => c !== '');
    const teamIdx = cells.indexOf(team);
    const afterTeam = teamIdx >= 0 ? cells.slice(teamIdx + 1) : cells;
    const playedCell = afterTeam.find(c => /^\d+$/.test(c));
    const played = playedCell ? parseInt(playedCell, 10) : NaN;
    const nums = cells.filter(c => /^\d+$/.test(c));
    const points = nums.length ? parseInt(nums[nums.length - 1], 10) : NaN;
    if (isNaN(played)) continue;
    // V-E-D: cells typically [played, G, E, P, Goles, +/-, Ptos]
    const g = afterTeam[1] ? parseInt(afterTeam[1], 10) : 0;
    const e = afterTeam[2] ? parseInt(afterTeam[2], 10) : 0;
    const p = afterTeam[3] ? parseInt(afterTeam[3], 10) : 0;
    out.push({ id: slug, nombre: team, escudo, v: isNaN(g) ? 0 : g, e: isNaN(e) ? 0 : e, d: isNaN(p) ? 0 : p, played, points });
  }
  return out;
}

function expectedScore(ra, rb) { return 1 / (1 + Math.pow(10, (rb - ra) / 400)); }

async function scrapeYear(year) {
  const outFile = path.join(DATA_DIR, `${year}.json`);
  if (fs.existsSync(outFile) && !force) {
    console.log(`[skip] ${outFile} ya existe (usá --force para re-scrapear)`);
    return JSON.parse(fs.readFileSync(outFile, 'utf8'));
  }

  // ELO de cierre del año anterior (si existe)
  const prevFile = path.join(DATA_DIR, `${year - 1}.json`);
  let prevElo = {};
  if (fs.existsSync(prevFile)) {
    try {
      const prev = JSON.parse(fs.readFileSync(prevFile, 'utf8'));
      for (const eq of (prev.equipos || [])) prevElo[eq.id || eq.nombre] = eq.elo;
    } catch (e) { console.log('   (no se pudo leer año anterior:', e.message, ')'); }
  }

  const leagueCodes = ['ARGC', 'ARG1'];
  let allStandings = [];
  let parcial = false;
  for (const code of leagueCodes) {
    const url = `${BASE}/torneo-final/tabelle/wettbewerb/${code}/saison_id/${year}`;
    console.log(`[standings] ${code} ${year}`);
    try {
      const html = await fetchHtml(url);
      await sleep(DELAY_MS);
      const st = parseStandings(html);
      console.log(`   ${st.length} equipos (${code})`);
      if (st.length === 0) parcial = true;
      // tag each standing with competition code
      for (const s of st) s.comp = code;
      allStandings = allStandings.concat(st);
    } catch (e) {
      console.log(`   ${code} err:`, e.message);
      parcial = true;
    }
  }
  // Dedupe by team name (keep first)
  const seenTeams = new Set();
  const standings = allStandings.filter(s => {
    if (seenTeams.has(s.nombre)) return false;
    seenTeams.add(s.nombre);
    return true;
  });
  console.log(`   Total unicos: ${standings.length}`);

  // Calcular ELO del año: base = cierre anterior (o 0), ajuste por puntos vs promedio
  const totalPts = standings.reduce((a, s) => a + (s.points || 0), 0);
  const totalPlayed = standings.reduce((a, s) => a + (s.played || 0), 0);
  const avgPtsPerGame = totalPlayed > 0 ? totalPts / totalPlayed : 1.5;

  const equipos = standings.map(s => {
    const prev = prevElo[s.id] ?? prevElo[s.nombre] ?? BASE_ELO;
    const ptsPerGame = s.played > 0 ? s.points / s.played : 0;
    const delta = (ptsPerGame - avgPtsPerGame) * K * Math.min(s.played, 40);
    const elo = Math.max(ELO_MIN, Math.min(ELO_MAX, Math.round(prev + delta)));
    return { id: s.id, nombre: s.nombre, escudo: s.escudo, v: s.v, e: s.e, d: s.d, played: s.played, points: s.points, elo };
  });

  // Torneos
  const torneos = leagueCodes.map(c => ({ codigo: c, nombre: c, temporada: year }));

  // Jugadores argentinos: top valores del año
  const jugadores_argentinos = [];
  try {
    const pUrl = `${BASE}/spieler-statistik/wertvollstespieler/marktwertetop?land_id=9&saison_id=${year}`;
    console.log(`[players] ${year}`);
    const pHtml = await fetchHtml(pUrl);
    await sleep(DELAY_MS);
    // parse rows
    const tableMatch = pHtml.match(/<table[^>]*class="[^"]*items[^"]*"[^>]*>([\s\S]*?)<\/table>/i);
    if (tableMatch) {
      const marker = /<tr class="(odd|even)">/g;
      const indices = [];
      let mm;
      while ((mm = marker.exec(pHtml)) !== null) indices.push(mm.index);
      indices.push(pHtml.length);
      const seen = new Set();
      for (let i = 0; i < indices.length - 1; i++) {
        const row = pHtml.slice(indices[i], indices[i + 1]);
        const nameMatch = row.match(/title="([^"]+)" href="\/[^"]*\/profil\/spieler\/\d+"/);
        if (!nameMatch) continue;
        const name = nameMatch[1].trim();
        if (!name || seen.has(name)) continue;
        seen.add(name);
        const posMatch = row.match(/<\/a><\/td><\/tr>\s*<tr><td>([^<]+)<\/td>/);
        const posicion = posMatch ? posMatch[1].trim() : '';
        const clubMatch = row.match(/title="([^"]+)" href="\/[^"]*\/startseite\/verein\/\d+"/);
        const club = clubMatch ? clubMatch[1].trim() : '';
        const valMatch = row.match(/marktwertverlauf[^>]*>([^<]+)</);
        const valor = valMatch ? valMatch[1].trim() : '';
        jugadores_argentinos.push({ nombre: name, posicion, club, valor, elo: 0 });
        if (seen.size >= 40) break;
      }
    }
    console.log(`   ${jugadores_argentinos.length} jugadores argentinos`);
  } catch (e) { console.log('   players err:', e.message); }

  // Jugadores extranjeros que jugaron en equipos argentinos: por ahora placeholder vacío
  // (se puede enriquecer con el top de cada club)
  const jugadores_extranjeros = [];

  const ligas = [
    { nombre: 'Liga Profesional', torneos: ['Torneo Apertura', 'Torneo Clausura'] },
    { nombre: 'Primera Nacional', torneos: [] },
  ];

  const data = { anio: year, parcial, equipos, torneos, ligas, jugadores_argentinos, jugadores_extranjeros };

  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(data, null, 2));
  console.log(`\nEscrito ${outFile}`);
  console.log(`   Equipos: ${equipos.length} | Torneos: ${torneos.length} | Jug. ARG: ${jugadores_argentinos.length} | Extranjeros: ${jugadores_extranjeros.length}`);
  console.log(`   ELO rango: ${Math.min(...equipos.map(e=>e.elo))} .. ${Math.max(...equipos.map(e=>e.elo))}`);
  return data;
}

scrapeYear(year).catch(e => { console.error('ERROR:', e.message); process.exit(1); });