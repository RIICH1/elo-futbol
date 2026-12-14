#!/usr/bin/env node
/**
 * generate_history.js
 *
 * Script independiente (Node.js) que genera el historial de ELO de equipos
 * (y opcionalmente jugadores) a partir de Transfermarkt, para inyectar
 * luego en la app Elo Futbol.
 *
 * Uso:
 *   node scripts/historico/generate_history.js --start 2023 --end 2025 --leagues ARGC,ARG1
 *
 * Salida:
 *   scripts/historico/output/historico_equipos.json
 *   scripts/historico/output/historico_jugadores.json
 *
 * Notas:
 *  - Transfermarkt ahora renderiza mucho contenido con JS, pero las tablas de
 *    posiciones (tabelle) siguen siendo server-side, por eso se scrapean.
 *  - El ELO se calcula a nivel de temporada (aproximacion): se parte de 1500
 *    para todos en el primer año y se ajusta segun los puntos obtenidos
 *    relativos al promedio de la liga.
 */

const fs = require('fs');
const path = require('path');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const BASE = 'https://www.transfermarkt.com.ar';
const DELAY_MS = 1500;

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function parseArgs() {
  const args = process.argv.slice(2);
  const out = { start: 2023, end: 2025, leagues: ['ARGC'] };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--start') out.start = parseInt(args[++i], 10);
    else if (args[i] === '--end') out.end = parseInt(args[++i], 10);
    else if (args[i] === '--leagues') out.leagues = args[++i].split(',').map(s => s.trim());
  }
  return out;
}

async function fetchHtml(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'es-AR,es;q=0.9,en;q=0.8' } });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + url);
  return res.text();
}

// Parsea la tabla de posiciones (class items) y devuelve [{team, played, points}]
function parseStandings(html) {
  const tableMatch = html.match(/<table[^>]*class="[^"]*items[^"]*"[^>]*>([\s\S]*?)<\/table>/i);
  if (!tableMatch) return [];
  const table = tableMatch[1];
  const rows = [...table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(m => m[1]);
  const out = [];
  for (const row of rows) {
    const clubMatch = row.match(/href="[^"]*\/verein\/\d+[^"]*"[^>]*>([^<]+)<\/a>/);
    if (!clubMatch) continue;
    const team = clubMatch[1].trim();
    // all td cells
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(m => m[1].replace(/<[^>]+>/g, '').trim()).filter(c => c !== '');
    // cells include the club name cell; played is the number right after club name, points is last
    // Find played: first numeric cell after the club name
    // The last numeric cell is points
    const teamIdx = cells.indexOf(team);
    const afterTeam = teamIdx >= 0 ? cells.slice(teamIdx + 1) : cells;
    const playedCell = afterTeam.find(c => /^\d+$/.test(c));
    const played = playedCell ? parseInt(playedCell, 10) : NaN;
    // points = last numeric cell in the row
    const nums = cells.filter(c => /^\d+$/.test(c));
    const points = nums.length ? parseInt(nums[nums.length - 1], 10) : NaN;
    if (isNaN(played) || isNaN(points)) continue;
    out.push({ team, played, points });
  }
  return out;
}

// ELO a nivel de temporada (aproximacion).
// Se parte de 1500 para todos. Cada temporada: delta = (ptsPorPartido - 1.5) * K * partidos
const K = 20;
function updateElo(eloMap, standings) {
  // promedio de puntos por partido de la liga (para "esperado")
  const totalPts = standings.reduce((a, s) => a + s.points, 0);
  const totalPlayed = standings.reduce((a, s) => a + s.played, 0);
  const avgPtsPerGame = totalPlayed > 0 ? totalPts / totalPlayed : 1.5;
  for (const s of standings) {
    const cur = eloMap[s.team] ?? 1500;
    const ptsPerGame = s.played > 0 ? s.points / s.played : 0;
    const delta = (ptsPerGame - avgPtsPerGame) * K * Math.min(s.played, 40);
    eloMap[s.team] = Math.round(cur + delta);
  }
  return eloMap;
}

async function scrapeLeague(leagueCode, start, end) {
  const eloByTeam = {}; // team -> { year: elo }
  const years = [];
  for (let y = start; y <= end; y++) {
    const url = `${BASE}/torneo-final/tabelle/wettbewerb/${leagueCode}/saison_id/${y}`;
    console.log(`[standings] ${leagueCode} ${y} -> ${url}`);
    try {
      const html = await fetchHtml(url);
      const standings = parseStandings(html);
      console.log(`   ${standings.length} equipos`);
      if (standings.length === 0) { console.log('   (sin datos, salteando)'); await sleep(DELAY_MS); continue; }
      // asegurar entrada para equipos nuevos
      for (const s of standings) if (!(s.team in eloByTeam)) eloByTeam[s.team] = {};
      // ELO del año anterior (o 1500)
      const prevElo = {};
      for (const t of Object.keys(eloByTeam)) prevElo[t] = (eloByTeam[t][y - 1] ?? 1500);
      const curElo = { ...prevElo };
      updateElo(curElo, standings);
      for (const t of Object.keys(curElo)) {
        eloByTeam[t][y] = curElo[t];
      }
      years.push(y);
    } catch (e) {
      console.log('   ERROR:', e.message);
    }
    await sleep(DELAY_MS);
  }
  return { leagueCode, years, eloByTeam };
}

async function scrapePlayers(start, end) {
  // Best-effort: lista de jugadores argentinos mas valiosos por temporada.
  // Transfermarkt: /spieler-statistik/wertvollstespieler/marktwertetop?land_id=9&saison_id=YYYY
  const out = [];
  for (let y = start; y <= end; y++) {
    const url = `${BASE}/spieler-statistik/wertvollstespieler/marktwertetop/land_id/9/saison_id/${y}`;
    console.log(`[players] ${y} -> ${url}`);
    try {
      const html = await fetchHtml(url);
      // nombres: links a /profil/spieler/
      const re = /href="[^"]*\/profil\/spieler\/\d+[^"]*"[^>]*>([^<]+)<\/a>/g;
      let m; const seen = new Set();
      while ((m = re.exec(html)) !== null) {
        const name = m[1].trim();
        if (!name || seen.has(name)) continue;
        seen.add(name);
        out.push({ jugador: name, año: y });
        if (seen.size >= 25) break;
      }
      console.log(`   ${seen.size} jugadores`);
    } catch (e) {
      console.log('   ERROR:', e.message);
    }
    await sleep(DELAY_MS);
  }
  return out;
}

async function main() {
  const { start, end, leagues } = parseArgs();
  console.log(`Rango: ${start}-${end} | Ligas: ${leagues.join(',')}`);

  const allTeams = {}; // team -> { year: elo }
  for (const lg of leagues) {
    const { eloByTeam } = await scrapeLeague(lg, start, end);
    for (const [team, years] of Object.entries(eloByTeam)) {
      if (!allTeams[team]) allTeams[team] = {};
      Object.assign(allTeams[team], years);
    }
  }

  // Convertir a array ordenado
  const years = [];
  for (let y = start; y <= end; y++) years.push(y);
  const equipos = Object.keys(allTeams).map(team => {
    const row = { equipo: team };
    for (const y of years) row[`elo_${y}`] = allTeams[team][y] ?? null;
    return row;
  });

  const outDir = path.join(__dirname, 'output');
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'historico_equipos.json'), JSON.stringify(equipos, null, 2));
  console.log(`\nEscrito historico_equipos.json (${equipos.length} equipos)`);

  const jugadores = await scrapePlayers(start, end);
  fs.writeFileSync(path.join(outDir, 'historico_jugadores.json'), JSON.stringify(jugadores, null, 2));
  console.log(`Escrito historico_jugadores.json (${jugadores.length} registros)`);
}

main().catch(e => { console.error(e); process.exit(1); });
