import { App } from '@capacitor/app';
import { Preferences } from '@capacitor/preferences';

import type {
  GithubAsset,
  GithubRelease,
  UpdateInfo,
} from '../types/github';

/**
 * Consulta de releases de GitHub para auto-actualización.
 *
 * - Repo público => API sin token (60 req/h por IP).
 * - La respuesta se cachea 10 min en Preferences para no quemar cuota
 *   en chequeos repetidos; force=true saltea la caché.
 * - 404 de /releases/latest = el repo todavía no tiene releases.
 */

export const REPO_OWNER = 'RIICH1';
export const REPO_NAME = 'elo-futbol';

const RELEASE_CACHE_TTL_MS = 10 * 60 * 1000;
const RELEASE_CACHE_KEY = 'elo_futbol_latest_release_v1';

interface ReleaseCache {
  fetchedAt: number;
  release: GithubRelease | null;
}

// ------------------------------------------------------------------
// Versiones
// ------------------------------------------------------------------

/** "v1.2.0" -> [1,2,0] | "1.0" -> [1,0,0] */
export function normalizeVersion(version: string): number[] {
  const parts = version
    .trim()
    .replace(/^v/i, '')
    .split('-')[0]
    .split('.')
    .map((p) => Number.parseInt(p, 10) || 0);
  while (parts.length < 3) parts.push(0);
  return parts;
}

/**
 * Esquema de versionado de Elo Futbol: X.Y.Z
 * - X: sin límite (1, 2, … 10, 11…)
 * - Y, Z: un solo dígito, de 0 a 9.
 *
 * Secuencia: 1.0.0 -> 1.0.1 -> … -> 1.0.9 -> 1.1.0 -> … -> 1.9.9 -> 2.0.0
 * Los tags de GitHub van SIN la "v" (ej. "1.0.0", nunca "v1.0.0"), y el
 * tag coincide con el versionName del APK de esa release.
 */
export function nextVersion(version: string): string {
  const [major, minor, patch] = normalizeVersion(version);
  let majorNext = major;
  let minorNext = minor;
  let patchNext = patch + 1;

  if (patchNext > 9) {
    patchNext = 0;
    minorNext += 1;
  }
  if (minorNext > 9) {
    minorNext = 0;
    majorNext += 1;
  }
  return `${majorNext}.${minorNext}.${patchNext}`;
}

/** >0 si a>b, 0 si iguales, <0 si a<b. */
export function compareVersions(a: string, b: string): number {
  const pa = normalizeVersion(a);
  const pb = normalizeVersion(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export async function getCurrentVersion(): Promise<string> {
  try {
    const info = await App.getInfo();
    return info.version || '1.0.0';
  } catch {
    return '1.0.0'; // web / sin plugin nativo
  }
}

/** Primer asset que parece APK: por content_type o por extensión. */
export function findApkAsset(assets: GithubAsset[] | undefined): GithubAsset | null {
  if (!assets || assets.length === 0) return null;
  return (
    assets.find((a) => a.content_type?.includes('android.package-archive')) ??
    assets.find((a) => a.name.toLowerCase().endsWith('.apk')) ??
    null
  );
}

// ------------------------------------------------------------------
// Caché de la última respuesta (10 min)
// ------------------------------------------------------------------

async function readReleaseCache(): Promise<ReleaseCache | null> {
  try {
    const { value } = await Preferences.get({ key: RELEASE_CACHE_KEY });
    if (!value) return null;
    const parsed = JSON.parse(value) as ReleaseCache;
    return parsed && typeof parsed.fetchedAt === 'number' ? parsed : null;
  } catch {
    return null;
  }
}

async function writeReleaseCache(cache: ReleaseCache): Promise<void> {
  await Preferences.set({ key: RELEASE_CACHE_KEY, value: JSON.stringify(cache) });
}

// ------------------------------------------------------------------
// API
// ------------------------------------------------------------------

async function fetchLatestRelease(): Promise<GithubRelease | null> {
  const res = await fetch(
    `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/releases/latest`,
    { headers: { Accept: 'application/vnd.github+json' } },
  );

  if (res.status === 404) return null; // sin releases todavía
  if (res.status === 403 || res.status === 429) {
    throw new Error(
      'GitHub limitó las consultas (rate limit). Esperá unos minutos e intentá de nuevo.',
    );
  }
  if (!res.ok) {
    throw new Error(`No se pudo consultar GitHub Releases (HTTP ${res.status}).`);
  }
  return (await res.json()) as GithubRelease;
}

export interface CheckUpdateOptions {
  /** true => ignora la caché de 10 min y consulta a GitHub ahora. */
  force?: boolean;
}

/**
 * Devuelve el estado de actualización. Nunca rompe la app:
 * sin red o con error, sirve la caché si existe y lo reporta en `error`.
 */
export async function checkForUpdate(
  options: CheckUpdateOptions = {},
): Promise<UpdateInfo> {
  const currentVersion = await getCurrentVersion();
  const cached = await readReleaseCache();
  const cacheFresh =
    cached !== null && Date.now() - cached.fetchedAt < RELEASE_CACHE_TTL_MS;

  let release: GithubRelease | null = cached?.release ?? null;
  let checkedAt = cached?.fetchedAt ?? Date.now();
  let fromCache = cacheFresh;
  let error: string | undefined;

  if (options.force || !cacheFresh) {
    try {
      release = await fetchLatestRelease();
      checkedAt = Date.now();
      fromCache = false;
      await writeReleaseCache({ fetchedAt: checkedAt, release }).catch(
        () => undefined,
      );
    } catch (err) {
      error =
        err instanceof Error
          ? err.message
          : 'No se pudo consultar GitHub Releases.';
      fromCache = cached !== null;
      if (!cached) {
        // Sin caché ni red: se reporta el error con release=null.
        return {
          currentVersion,
          latestRelease: null,
          hasUpdate: false,
          apkAsset: null,
          checkedAt,
          fromCache: false,
          error,
        };
      }
    }
  }

  const apkAsset = release ? findApkAsset(release.assets) : null;
  const hasUpdate =
    release !== null && compareVersions(release.tag_name, currentVersion) > 0;

  return {
    currentVersion,
    latestRelease: release,
    hasUpdate,
    apkAsset,
    checkedAt,
    fromCache,
    error,
  };
}
