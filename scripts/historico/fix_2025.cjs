const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const BASE = 'https://www.transfermarkt.com.ar';
const tmp = 'C:/Users/marce/AppData/Local/Temp/gx';
fs.mkdirSync(tmp, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fetchText(url) {
  const out = path.join(tmp, String(Date.now()) + '.html');
  execFileSync('curl.exe', ['-s', '--max-time', '30', '-A', UA, url, '-o', out]);
  const text = fs.readFileSync(out, 'utf8');
  fs.unlinkSync(out);
  if (/captcha|verify you are human/i.test(text)) throw new Error('BLOCKED captcha');
  return text;
}

function readJson(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
}

function writeJson(p, data) {
  fs.writeFileSync(p, JSON.stringify(data, null, 2));
}

function parseStandings(html) {
  const tables = [...html.matchAll(/<table[^>]*class="[^"]*items[^"]*"[^>]*>([\s\S]*?)<\/table>/gi)];
  const out = [];
  for (const t of tables) {
    const rows = [...t[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => m[1]);
    for (const row of rows) {
      const clubMatch = row.match(/href="([^"]*\/verein\/(\d+)[^"]*)"[^>]*>([^<]+)<\/a>/);
      if (!clubMatch) continue;
      const team = clubMatch[3].trim();
      const clubId = clubMatch[2];
      const slugMatch = clubMatch[1].match(/^\/([^/]+)\//);
      const slug = slugMatch ? slugMatch[1] : team.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const escudoMatch = row.match(/src="(https:\/\/img\.a\.transfermarkt\.technology\/wappen\/[^"]+)"/);
      const escudo = escudoMatch ? escudoMatch[1] : '';
      const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1].replace(/<[^>]+>/g, '').trim()).filter((c) => c !== '');
      const teamIdx = cells.indexOf(team);
      const afterTeam = teamIdx >= 0 ? cells.slice(teamIdx + 1) : cells;
      const nums = cells.filter((c) => /^\d+$/.test(c));
      const played = nums.length ? parseInt(nums[0], 10) : NaN;
      const points = nums.length ? parseInt(nums[nums.length - 1], 10) : NaN;
      if (isNaN(played)) continue;
      const g = parseInt(afterTeam[1], 10);
      const e = parseInt(afterTeam[2], 10);
      const p = parseInt(afterTeam[3], 10);
      out.push({ id: clubId, nombre: team, escudo, v: isNaN(g) ? 0 : g, e: isNaN(e) ? 0 : e, d: isNaN(p) ? 0 : p, played, points });
    }
  }
  return out;
}

function parseValueToEur(raw) {
  if (!raw) return null;
  const text = raw.replace(/\u00a0/g, ' ').trim().toLowerCase();
  const match = text.match(/([\d][\d.,]*)/);
  if (!match) return null;
  const amount = Number(match[1].replace(/\./g, '').replace(',', '.'));
  if (Number.isNaN(amount)) return null;
  if (/m(?!il)/.test(text)) return Math.round(amount * 1_000_000);
  if (/mil|k\b|thousand/.test(text)) return Math.round(amount * 1_000);
  return Math.round(amount);
}

function parsePlayers(html) {
  const i = html.indexOf('class="items"');
  const seg = i >= 0 ? html.slice(i) : html;
  const starts = [];
  for (const m of seg.matchAll(/<tr class="(odd|even)">/g)) starts.push(m.index);
  const end = seg.indexOf('</tbody>');
  const limit = end >= 0 ? end : seg.length;
  const out = [];
  for (let k = 0; k < starts.length; k++) {
    const s = starts[k];
    const e = k + 1 < starts.length ? starts[k + 1] : limit;
    const row = seg.slice(s, e);
    const prof = row.match(/\/profil\/spieler\/(\d+)[^>]*>([^<]*)</);
    if (!prof) continue;
    const id = prof[1];
    const nombre = prof[2].trim();
    const posMatch = row.match(/<\/tr>\s*<tr>\s*<td>([^<]*)<\/td>/);
    const posicion = posMatch ? posMatch[1].trim() : '';
    let club = '';
    let clubId = '';
    const clubAnchor = row.match(/<a title="([^"]+)" href="[^"]*\/verein\/(\d+)"/);
    if (clubAnchor) { club = clubAnchor[1].trim(); clubId = clubAnchor[2]; }
    else {
      const clubImg = row.match(/<img[^>]*title="([^"]+)"[^>]*alt="[^"]*"[^>]*class=""/);
      if (clubImg) club = clubImg[1].trim();
    }
    const valorMatch = row.match(/class="rechts hauptlink"[^>]*>\s*<a[^>]*>([^<]+)<\/a>/);
    const valor = valorMatch ? valorMatch[1].trim() : '';
    const edadMatch = row.match(/<td class="zentriert">(\d+)<\/td>/);
    const edad = edadMatch ? edadMatch[1] : '';
    const valorEur = parseValueToEur(valor);
    out.push({ id, nombre, posicion, edad, club, clubId, valor, valorEur });
  }
  return out;
}

const year = parseInt(process.argv[2], 10);
if (isNaN(year)) { console.error('Uso: node scripts/historico/fix_2025.cjs <anio>'); process.exit(1); }
const dataDir = path.join(__dirname, 'data');
const ckDir = path.join(__dirname, 'checkpoint');
fs.mkdirSync(ckDir, { recursive: true });

const outFile = path.join(dataDir, `${year}.json`);
const ckStandings = path.join(ckDir, `${year}_standings.json`);
const ckPlayers = path.join(ckDir, `${year}_players.json`);

async function main() {
  let standings = readJson(ckStandings);
  if (!standings) {
    standings = [];
    const seen = new Set();
    for (const code of ['ARGC', 'ARG1']) {
      const url = `${BASE}/torneo-final/tabelle/wettbewerb/${code}/saison_id/${year}`;
      console.log(`[standings] ${code} ${year}`);
      try {
        const html = await fetchText(url);
        const tables = [...html.matchAll(/<table[^>]*class="[^"]*items[^"]*"[^>]*>/gi)];
        console.log(`   tablas items: ${tables.length}`);
        const st = parseStandings(html);
        for (const s of st) {
          if (seen.has(s.id)) continue;
          seen.add(s.id);
          standings.push({ ...s, comp: code });
        }
        console.log(`   acumulado: ${standings.length}`);
      } catch (e) {
        console.log('   err:', e.message);
      }
      await sleep(5000);
    }
    writeJson(ckStandings, standings);
    console.log(`   total unicos por id: ${standings.length}`);
  } else {
    console.log(`[standings] checkpoint: ${standings.length} equipos`);
  }

  let players = readJson(ckPlayers);
  // Invalidar checkpoints viejos sin campos nuevos.
  if (players && players.length && !players[0]?.posicion && players[0]?.posicion !== '') {
    players = null;
  }
  if (players && players.length && players[0]?.valor === undefined) players = null;
  if (!players) {
    players = [];
    const seen = new Set();
    const PAGE_SIZE = 25;
    const MAX_PAGES = 25;
    for (let page = 1; page <= MAX_PAGES; page++) {
      const ckPage = path.join(ckDir, `${year}_players_p${page}.json`);
      let pageData = readJson(ckPage);
      // Invalidar checkpoint de página viejo (sin posicion/valor).
      if (pageData && Array.isArray(pageData.items) && pageData.items.length > 0 && pageData.items[0]?.valor === undefined) {
        pageData = null;
      }
      if (!pageData) {
        const url = `${BASE}/spieler-statistik/wertvollstespieler/marktwertetop?land_id=9&saison_id=${year}&page=${page}`;
        console.log(`[players] page ${page}`);
        try {
          const html = await fetchText(url);
          const items = parsePlayers(html);
          pageData = { page, rows: items.length, items };
          writeJson(ckPage, pageData);
        } catch (e) {
          console.log('   err:', e.message);
          writeJson(ckPage, { page, rows: -1, items: [], error: e.message });
          break;
        }
        await sleep(6000);
      }
      for (const it of pageData.items || []) {
        if (seen.has(it.id)) continue;
        seen.add(it.id);
        players.push({ id: it.id, nombre: it.nombre, posicion: it.posicion || '', club: it.club || '', clubId: it.clubId || '', valor: it.valor || '', valorEur: it.valorEur, elo: 0 });
        console.log(`   jugador ${players.length}: ${it.nombre} (${it.id}) ${it.valor || ''}`);
      }
      console.log(`   acumulado: ${players.length}`);
      if (pageData.items && pageData.items.length < PAGE_SIZE) break;
    }
    writeJson(ckPlayers, players);
    console.log(`   total jugadores: ${players.length}`);
  } else {
    console.log(`[players] checkpoint: ${players.length} jugadores`);
  }

  const prevFile = path.join(dataDir, `${year - 1}.json`);
  const prev = readJson(prevFile) || {};
  const prevElo = {};
  for (const eq of prev.equipos || []) prevElo[eq.id] = eq.elo;

  const totalPts = standings.reduce((a, s) => a + (s.points || 0), 0);
  const totalPlayed = standings.reduce((a, s) => a + (s.played || 0), 0);
  const avgPtsPerGame = totalPlayed > 0 ? totalPts / totalPlayed : 1.5;

  const equipos = standings.map((s) => {
    const prevE = prevElo[s.id] ?? prevElo[s.nombre] ?? 0;
    const ptsPerGame = s.played > 0 ? s.points / s.played : 0;
    const delta = (ptsPerGame - avgPtsPerGame) * 32 * Math.min(s.played, 40);
    const elo = Math.max(-5000, Math.min(5000, Math.round(prevE + delta)));
    return { id: s.id, nombre: s.nombre, escudo: s.escudo, v: s.v, e: s.e, d: s.d, played: s.played, points: s.points, elo };
  });

  // Calcular ELO inicial de jugadores (Opcion b).
  const vals = players.map((p) => p.valorEur).filter((v) => typeof v === 'number' && v > 0);
  let useValue = vals.length >= Math.max(10, players.length * 0.5);
  if (useValue) {
    const logs = vals.map((v) => Math.log10(v));
    const sorted = [...logs].sort((a, b) => a - b);
    const median = sorted.length % 2 === 0
      ? (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2
      : sorted[Math.floor(sorted.length / 2)];
    const devs = logs.map((l) => Math.abs(l - median));
    const maxDev = Math.max(...devs, 1e-9);
    const scale = Math.min(300, Math.max(100, 400 / maxDev));
    for (const p of players) {
      if (typeof p.valorEur === 'number' && p.valorEur > 0) {
        const elo = Math.round((Math.log10(p.valorEur) - median) * scale);
        p.elo = Math.max(-500, Math.min(500, elo));
      } else {
        p.elo = 0;
      }
    }
    console.log(`ELO por valor: medianLog=${median.toFixed(3)} scale=${scale.toFixed(1)} (n=${vals.length})`);
  } else {
    const N = players.length;
    players.forEach((p, i) => {
      p.elo = Math.round(400 - (i / Math.max(1, N - 1)) * 800);
    });
    console.log(`ELO proxy por ranking: N=${N}`);
  }

  const torneos = ['ARGC', 'ARG1'].map((c) => ({ codigo: c, nombre: c, temporada: year }));

  const ligas = [
    { nombre: 'Liga Profesional', torneos: ['Torneo Apertura', 'Torneo Clausura'] },
    { nombre: 'Primera Nacional', torneos: [] },
  ];

  const data = {
    anio: year,
    parcial: standings.length < 30,
    equipos,
    torneos,
    ligas,
    jugadores_argentinos: players.map((p) => ({
      id: p.id,
      nombre: p.nombre,
      posicion: p.posicion || '',
      club: p.club || '',
      clubId: p.clubId || '',
      valor: p.valor || '',
      valorEur: typeof p.valorEur === 'number' ? p.valorEur : 0,
      elo: p.elo,
    })),
    jugadores_extranjeros: [],
  };

  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  writeJson(outFile, data);

  console.log(`\nEscrito ${outFile}`);
  console.log(`   Equipos: ${equipos.length} | Jugadores ARG: ${data.jugadores_argentinos.length} | Torneos: ${torneos.length} | Ligas: ${ligas.length}`);
  console.log(`   ELO equipos rango: ${Math.min(...equipos.map((e) => e.elo))} .. ${Math.max(...equipos.map((e) => e.elo))}`);
  const elos = data.jugadores_argentinos.map((p) => p.elo);
  console.log(`   ELO jugadores rango: ${Math.min(...elos)} .. ${Math.max(...elos)}`);
  console.log('   Top 5:', data.jugadores_argentinos.slice(0, 5).map((p) => `${p.nombre} ${p.valor} -> ${p.elo}`).join(' | '));
  console.log('   Bottom 5:', data.jugadores_argentinos.slice(-5).map((p) => `${p.nombre} ${p.valor} -> ${p.elo}`).join(' | '));
}

main().catch((e) => { console.error('ERROR:', e.message); process.exit(1); });
