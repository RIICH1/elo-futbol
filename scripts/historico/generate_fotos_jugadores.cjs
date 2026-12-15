#!/usr/bin/env node
/**
 * generate_fotos_jugadores.cjs
 *
 * Rescata la URL de retrato versionada (og:image) de cada jugador del
 * histórico 2025 desde su ficha de Transfermarkt (por id TM, slug genérico
 * "jugador" — TM redirige al slug canónico).
 *
 * Salida: public/historico/jugadores_fotos.json { fotos: { "<tmId>": "<url>" } }
 * Checkpoint: checkpoint/fotos_2025.json (reanuda solo).
 * Delays ~1,2 s; ante 403/429/captcha guarda y se detiene (exit 2).
 */

const fs = require('fs');
const path = require('path');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'public', 'historico', '2025.json');
const OUT = path.join(ROOT, 'public', 'historico', 'jugadores_fotos.json');
const CP = path.join(__dirname, 'checkpoint', 'fotos_2025.json');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class BlockedError extends Error {}

async function fetchOgImage(id) {
  const url = `https://www.transfermarkt.com.ar/jugador/profil/spieler/${id}`;
  let res;
  try {
    res = await fetch(url, {
      headers: { 'User-Agent': UA, 'Accept-Language': 'es-AR,es;q=0.9' },
      redirect: 'follow',
    });
  } catch (e) {
    throw new Error(`fetch falló (${e.message})`);
  }
  if (res.status === 403 || res.status === 429) {
    throw new BlockedError(`HTTP ${res.status} en ${url}`);
  }
  if (!res.ok) return null;
  const html = await res.text();
  if (/captcha|are you a robot|unusual traffic/i.test(html)) {
    throw new BlockedError(`posible captcha en ${url}`);
  }
  const m = html.match(/<meta property="og:image" content="([^"]+)"/);
  const foto = m ? m[1] : null;
  return foto && foto.includes('/portrait/') ? foto : null;
}

async function main() {
  const data = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const jugadores = data.jugadores_argentinos || [];
  let cp = { done: {} };
  try {
    if (fs.existsSync(CP)) cp = JSON.parse(fs.readFileSync(CP, 'utf8'));
    if (!cp.done) cp = { done: {} };
  } catch (e) {
    console.warn('checkpoint ilegible, arrancando de cero:', e.message);
  }
  const save = () => {
    fs.mkdirSync(path.dirname(CP), { recursive: true });
    fs.writeFileSync(CP, JSON.stringify(cp, null, 1));
    fs.writeFileSync(OUT, JSON.stringify({ fotos: cp.done }, null, 1) + '\n');
  };

  console.log(`Fotos 2025: ${jugadores.length} jugadores, ya hechos: ${Object.keys(cp.done).length}`);
  for (const j of jugadores) {
    const id = String(j.id);
    if (cp.done[id] !== undefined) continue;
    try {
      cp.done[id] = await fetchOgImage(id);
    } catch (e) {
      if (e instanceof BlockedError) {
        save();
        console.error(`DETENIDO por bloqueo en ${id}: ${e.message}`);
        process.exit(2);
      }
      console.warn(`  ${id} (${j.nombre}): error (${e.message}), null`);
      cp.done[id] = null;
    }
    save();
    await sleep(3000);
  }
  const conFoto = Object.values(cp.done).filter(Boolean).length;
  console.log(`\nEscrito ${OUT}: ${conFoto}/${jugadores.length} con foto`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
