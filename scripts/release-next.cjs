#!/usr/bin/env node
/**
 * release-next.cjs — auto-versionado y publicación.
 *
 * Calcula el siguiente X.Y.Z a partir del mayor tag semántico del repo,
 * actualiza package.json (`version`) y android/app/build.gradle (`versionName`
 * y `versionCode` +1), commitea, hace push a origin/main, crea el tag SIN "v"
 * y lo hace push. El APK lo compila GitHub Actions al empujar el tag.
 *
 * Regla X.Y.Z (Y y Z de un solo dígito, X sin límite):
 *   Z 0-8            -> Z+1                 (1.2.3 -> 1.2.4)
 *   Z=9, Y 0-8       -> Y+1, Z=0            (1.2.9 -> 1.3.0)
 *   Y=9, Z=9         -> X+1, Y=0, Z=0       (1.9.9 -> 2.0.0)
 *
 * Uso:
 *   node scripts/release-next.cjs            # bump + commit + push + tag + push tag
 *   node scripts/release-next.cjs --dry-run  # solo muestra la versión siguiente
 *
 * Requiere: tree limpio (sin cambios no commiteados) y remoto origin configurado.
 */

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PKG = path.join(ROOT, 'package.json');
const GRADLE = path.join(ROOT, 'android', 'app', 'build.gradle');

function git(args, { allowFail = false } = {}) {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch (e) {
    if (allowFail) return '';
    throw new Error(`git ${args.join(' ')} falló: ${e.message}`);
  }
}

/** Mayor tag semántico X.Y.Z (ignora tags no numéricos como "1.2.7-release"). */
function latestVersion() {
  const out = git(['tag', '--list'], { allowFail: true });
  const semver = /^(\d+)\.(\d+)\.(\d+)$/;
  let best = null;
  for (const line of out.split(/\r?\n/)) {
    const t = line.trim();
    const m = semver.exec(t);
    if (!m) continue;
    const v = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (!best || v[0] > best[0] || (v[0] === best[0] && v[1] > best[1]) || (v[0] === best[0] && v[1] === best[1] && v[2] > best[2])) {
      best = v;
    }
  }
  if (!best) throw new Error('No se encontró ningún tag semántico X.Y.Z en el repo.');
  return best;
}

/**
 * Siguiente versión según la regla X.Y.Z (Y y Z se rompen al llegar a 9):
 *   Z < 9            -> Z+1                 (1.2.3 -> 1.2.4)
 *   Z >= 9, Y < 9    -> Y+1, Z=0            (1.2.9 -> 1.3.0)
 *   Y >= 9, Z >= 9   -> X+1, Y=0, Z=0       (1.9.9 -> 2.0.0)
 * Nota: con componentes multi-dígito (ej. 1.2.20) se aplica el mismo
 * "desborde": Z>=9 desborda a Y. Ver docs/release.md.
 */
function nextVersion([x, y, z]) {
  if (z < 9) return [x, y, z + 1];
  if (y < 9) return [x, y + 1, 0];
  return [x + 1, 0, 0];
}

const fmt = ([x, y, z]) => `${x}.${y}.${z}`;

function main() {
  const dryRun = process.argv.includes('--dry-run');

  // Tree limpio salvo los archivos que este script va a modificar.
  const status = git(['status', '--porcelain']);
  const dirty = status.split(/\r?\n/).filter((l) => l.trim() !== '');
  if (dirty.length > 0) {
    console.error('ERROR: hay cambios no commiteados. Commiteá y pusheá antes de publicar.');
    console.error(dirty.join('\n'));
    process.exit(1);
  }

  const cur = latestVersion();
  const next = nextVersion(cur);
  const nextStr = fmt(next);

  if (dryRun) {
    console.log(`Última versión: ${fmt(cur)}`);
    console.log(`Próxima versión: ${nextStr}`);
    console.log('(dry-run: no se modificó nada)');
    return;
  }

  // Bump package.json
  const pkg = JSON.parse(fs.readFileSync(PKG, 'utf8'));
  pkg.version = nextStr;
  fs.writeFileSync(PKG, JSON.stringify(pkg, null, 2) + '\n');

  // Bump build.gradle: versionName y versionCode +1
  let gradle = fs.readFileSync(GRADLE, 'utf8');
  const vcMatch = gradle.match(/versionCode\s+(\d+)/);
  const vnMatch = gradle.match(/versionName\s+"([^"]+)"/);
  if (!vcMatch) throw new Error('No encontré versionCode en android/app/build.gradle');
  if (!vnMatch) throw new Error('No encontré versionName en android/app/build.gradle');

  const newCode = Number(vcMatch[1]) + 1;
  const oldName = vnMatch[1];
  if (oldName !== fmt(cur)) {
    console.warn(`AVISO: versionName del gradle (${oldName}) difiere del mayor tag (${fmt(cur)}). Usando el tag como base para el bump y actualizando versionName a ${nextStr}.`);
  }
  gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${newCode}`);
  gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${nextStr}"`);
  fs.writeFileSync(GRADLE, gradle);

  console.log(`Bump: ${fmt(cur)} -> ${nextStr} (versionCode ${vcMatch[1]} -> ${newCode})`);

  // Commit + push main
  git(['add', 'package.json', 'android/app/build.gradle']);
  git(['commit', '-m', `chore: release ${nextStr}`]);
  git(['push', 'origin', 'main']);

  // Tag sin "v" + push del tag
  git(['tag', nextStr]);
  git(['push', 'origin', nextStr]);

  console.log(`Listo. Tag ${nextStr} pusheado. GitHub Actions compilará el APK y lo adjuntará al Release.`);
}

try {
  main();
} catch (e) {
  console.error('ERROR:', e.message);
  process.exit(1);
}