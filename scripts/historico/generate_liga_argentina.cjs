#!/usr/bin/env node
/**
 * generate_liga_argentina.cjs
 *
 * Scrapea la Primera Division Argentina en Transfermarkt temporada por temporada,
 * extrae los partidos jugados y calcula el ELO clasico (K=32, base 1500)
 * partido a partido.
 *
 * Uso:
 *   node scripts/historico/generate_liga_argentina.cjs 2025 2025
 *   node scripts/historico/generate_liga_argentina.cjs 1980 2025
 *
 * Salida: scripts/historico/output/historico_liga_argentina.json
 * Checkpoint: scripts/historico/checkpoint_liga.json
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

const args = process.argv.slice(2);
const startYear = parseInt(args[0] || '2025', 10);
const endYear = parseInt(args[1] || startYear, 10);

const ROOT = path.join(__dirname);
const OUT_DIR = path.join(ROOT, 'output');
const CHECKPOINT = path.join(ROOT, 'checkpoint_liga.json');
const OUTPUT = path.join(OUT_DIR, 'historico_liga_argentina.json');

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function fetchHtml(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'es-AR,es;q=0.9,en;q=0.8' } });
  if (res.status === 403 || res.status === 429) throw new Error('BLOCKED ' + res.status);
  if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + url);
  const text = await res.text();
  if (/captcha|verify you are human|access denied/i.test(text)) throw new Error('BLOCKED captcha');
  return text;
}

function slugify(name) {
  return name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

// --- Standings: equipos de una temporada ---
function parseStandings(html) {
  const tableMatch = html.match(/<table[^>]*class="[^"]*items[^"]*"[^>]*>([\s\S]*?)<\/table>/i);
  if (!tableMatch) return [];
  const rows = [...tableMatch[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(m => m[1]);
  const out = [];
  for (const row of rows) {
    const clubMatch = row.match(/href="([^"]*\/verein\/(\d+)[^"]*)"[^>]*>([^<]+)<\/a>/);
    if (!clubMatch) continue;
    const clubPath = clubMatch[1];
    const clubId = clubMatch[2];
    const team = clubMatch[3].trim();
    const slugMatch = clubPath.match(/^\/([^/]+)\//);
    const slug = slugMatch ? slugMatch[1] : slugify(team);
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(m => m[1].replace(/<[^>]+>/g, '').trim()).filter(c => c !== '');
    const teamIdx = cells.indexOf(team);
    const afterTeam = teamIdx >= 0 ? cells.slice(teamIdx + 1) : cells;
    const playedCell = afterTeam.find(c => /^\d+$/.test(c));
    const played = playedCell ? parseInt(playedCell, 10) : NaN;
    const nums = cells.filter(c => /^\d+$/.test(c));
    const points = nums.length ? parseInt(nums[nums.length - 1], 10) : NaN;
    if (isNaN(played)) continue;
    out.push({ team, played, points, slug, clubId });
  }
  return out;
}

// --- Club schedule: partidos de un equipo en la temporada ---
function parseClubSchedule(html, clubName) {
  // rows contain: fecha, vs, resultado
  const matches = [];
  // Each match row: <tr> ... fecha dd/mm/yyyy ... opponent link ... score X:Y ... </tr>
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(m => m[1]);
  for (const row of rows) {
    // score link to spielbericht
    const scoreMatch = row.match(/href="[^"]*spielbericht[^"]*"[^>]*>\s*(\d+)\s*:\s*(\d+)\s*<\/a>/);
    if (!scoreMatch) continue;
    const homeGoals = parseInt(scoreMatch[1], 10);
    const awayGoals = parseInt(scoreMatch[2], 10);
    // opponent
    const oppMatch = row.match(/href="[^"]*\/verein\/\d+[^"]*"[^>]*>([^<]+)<\/a>/);
    if (!oppMatch) continue;
    const opponent = oppMatch[1].trim();
    if (opponent === clubName) continue;
    // date
    const dateMatch = row.match(/(\d{2})\.(\d{2})\.(\d{4})/);
    const date = dateMatch ? `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}` : '';
    // home/away: determine by "vs" marker or by checking if club is first
    // Transfermarkt schedule: row has class 'heim' or 'gast' sometimes; fallback: check text for "(H)" 
    let isHome = true;
    if (/auswärts|away|gast/i.test(row)) isHome = false;
    // Heuristic: if opponent link appears before score, club is home? We'll set homeTeam = clubName when isHome
    matches.push({ date, club: clubName, opponent, homeGoals, awayGoals, isHome });
  }
  return matches;
}

function expectedScore(ra, rb) {
  return 1 / (1 + Math.pow(10, (rb - ra) / 400));
}

function updateMatch(elo, home, away, hg, ag) {
  const ra = elo[home] ?? BASE_ELO;
  const rb = elo[away] ?? BASE_ELO;
  const ea = expectedScore(ra, rb);
  const eb = expectedScore(rb, ra);
  let sa, sb;
  if (hg > ag) { sa = 1; sb = 0; }
  else if (hg < ag) { sa = 0; sb = 1; }
  else { sa = 0.5; sb = 0.5; }
  elo[home] = Math.max(ELO_MIN, Math.min(ELO_MAX, Math.round(ra + K * (sa - ea))));
  elo[away] = Math.max(ELO_MIN, Math.min(ELO_MAX, Math.round(rb + K * (sb - eb))));
}

async function scrapeSeason(year, leagueCode) {
  const url = `${BASE}/torneo-final/tabelle/wettbewerb/${leagueCode}/saison_id/${year}`;
  console.log(`[standings] ${leagueCode} ${year}`);
  const html = await fetchHtml(url);
  const standings = parseStandings(html);
  console.log(`   ${standings.length} equipos`);
  return standings;
}

function loadCheckpoint() {
  try { return JSON.parse(fs.readFileSync(CHECKPOINT, 'utf8')); } catch { return { lastYear: null, elo: {}, matches: [] }; }
}
function saveCheckpoint(cp) {
  fs.writeFileSync(CHECKPOINT, JSON.stringify(cp));
}

async function main() {
  if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });

  const leagueCode = 'ARGC';
  const cp = loadCheckpoint();
  let elo = cp.elo || {};
  const allMatches = cp.matches || [];
  const processedYears = new Set(cp.processedYears || []);
  const seasonSnapshots = cp.seasonSnapshots || {}; // year -> {team: elo}

  const start = Math.max(startYear, (cp.lastYear ? cp.lastYear + 1 : startYear));

  for (let year = start; year <= endYear; year++) {
    if (processedYears.has(year)) { console.log(`[skip] ${year} ya procesado`); continue; }
    console.log(`\n=== Temporada ${year} ===`);
    try {
      const standings = await scrapeSeason(year, leagueCode);
      await sleep(DELAY_MS);
      if (standings.length === 0) { console.log('   sin standings, salteando'); processedYears.add(year); cp.lastYear = year; cp.processedYears = [...processedYears]; saveCheckpoint(cp); continue; }

      // asegurar equipos en elo
      for (const s of standings) if (!(s.team in elo)) elo[s.team] = BASE_ELO;

      // scrape schedule de cada equipo -> partidos
      const yearMatches = [];
      const seenMatchKeys = new Set();
      for (const s of standings) {
        const schedUrl = `${BASE}/${s.slug}/spielplan/verein/${s.clubId}/saison_id/${year}`;
        console.log(`   [schedule] ${s.team}`);
        try {
          const html = await fetchHtml(schedUrl);
          const ms = parseClubSchedule(html, s.team);
          for (const m of ms) {
            // dedupe: key = sorted teams + date
            const key = [m.club, m.opponent].sort().join('|') + '|' + m.date;
            if (seenMatchKeys.has(key)) continue;
            seenMatchKeys.add(key);
            // only count matches with a score
            if (isNaN(m.homeGoals) || isNaN(m.awayGoals)) continue;
            // determine home/away team names
            const homeTeam = m.isHome ? m.club : m.opponent;
            const awayTeam = m.isHome ? m.opponent : m.club;
            const hg = m.isHome ? m.homeGoals : m.awayGoals;
            const ag = m.isHome ? m.awayGoals : m.homeGoals;
            yearMatches.push({ date: m.date, home: homeTeam, away: awayTeam, hg, ag });
          }
        } catch (e) {
          console.log(`     err schedule ${s.team}:`, e.message);
        }
        await sleep(DELAY_MS);
      }
      console.log(`   partidos unicos: ${yearMatches.length}`);

      // Ensure all teams in elo
      for (const m of yearMatches) {
        if (!(m.home in elo)) elo[m.home] = BASE_ELO;
        if (!(m.away in elo)) elo[m.away] = BASE_ELO;
      }

      // Sort matches by date
      yearMatches.sort((a, b) => (a.date || '').localeCompare(b.date || ''));

      if (yearMatches.length > 0) {
        // Apply ELO match by match
        for (const m of yearMatches) {
          updateMatch(elo, m.home, m.away, m.hg, m.ag);
        }
      } else {
        // Fallback: aproximacion por temporada (puntos vs promedio)
        console.log('   (sin partidos parseados: usando aproximacion por puntos)');
        const totalPts = standings.reduce((a, s) => a + (s.points || 0), 0);
        const totalPlayed = standings.reduce((a, s) => a + (s.played || 0), 0);
        const avgPtsPerGame = totalPlayed > 0 ? totalPts / totalPlayed : 1.5;
        for (const s of standings) {
          const cur = elo[s.team] ?? BASE_ELO;
          const ptsPerGame = s.played > 0 ? s.points / s.played : 0;
          const delta = (ptsPerGame - avgPtsPerGame) * K * Math.min(s.played, 40);
          elo[s.team] = Math.max(ELO_MIN, Math.min(ELO_MAX, Math.round(cur + delta)));
        }
      }

      const snapshot = {};
      for (const t of Object.keys(elo)) snapshot[t] = elo[t];
      seasonSnapshots[year] = snapshot;

      processedYears.add(year);
      cp.lastYear = year;
      cp.processedYears = [...processedYears];
      cp.elo = elo;
      cp.matches = allMatches.concat(yearMatches.map(m => ({ year, ...m })));
      allMatches.push(...yearMatches.map(m => ({ year, ...m })));
      cp.matches = allMatches;
      cp.seasonSnapshots = seasonSnapshots;
      saveCheckpoint(cp);
      console.log(`   OK. ELO River: ${elo['River Plate'] ?? 'n/a'} | Boca: ${elo['Boca Juniors'] ?? 'n/a'}`);
    } catch (e) {
      console.log('   ERROR temporada:', e.message);
      if (/BLOCKED/i.test(e.message)) {
        console.log('   Bloqueado. Guardando checkpoint y deteniendo.');
        saveCheckpoint(cp);
        process.exit(0);
      }
    }
    await sleep(DELAY_MS);
  }

  // Output
  const years = [];
  for (let y = startYear; y <= endYear; y++) years.push(y);
  const equipos = Object.keys(elo).map(team => {
    const row = { id: slugify(team), nombre: team, elo_por_anio: {} };
    for (const y of years) {
      // usar snapshot si existe, sino el actual
      if (seasonSnapshots[y] && seasonSnapshots[y][team] != null) row.elo_por_anio[y] = seasonSnapshots[y][team];
      else if (y === endYear) row.elo_por_anio[y] = elo[team];
    }
    return row;
  });

  if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(OUTPUT, JSON.stringify({ equipos }, null, 2));
  console.log(`\nEscrito ${OUTPUT} (${equipos.length} equipos)`);
}

main().catch(e => { console.error(e); process.exit(1); });
