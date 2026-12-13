import { Preferences } from '@capacitor/preferences';

import { TransfermarktScraper } from '../plugins/transfermarkt';
import type {
  Player,
  RankingData,
  RankingResponse,
} from '../types/transfermarkt';

/**
 * Servicio de ranking: única puerta de acceso a los datos.
 *
 * Capas, en orden:
 *  1. Plugin nativo (Android): caché SharedPreferences TTL 24 h propia;
 *     si no hay caché fresca, scrapea con delays anti-bloqueo.
 *  2. Caché TS (Capacitor Preferences): copia del último resultado
 *     exitoso. Sirve para render instantáneo al abrir y como fallback
 *     en web o si el nativo rechaza sin datos.
 *
 * Regla anti-martillo: NUNCA se llama al nativo con forceRefresh
 * sin confirmación del usuario (la UI lo controla).
 */

export const RANKING_TTL_MS = 24 * 60 * 60 * 1000; // 24 h

const CACHE_KEY = 'elo_futbol_ranking_cache_v1';

interface StoredCache {
  savedAt: number;
  data: RankingData;
}

export interface RankingResult {
  players: Player[];
  scrapedAt: number;
  fromCache: boolean;
  stale: boolean;
  error?: string;
}

// ------------------------------------------------------------------
// Parseo/normalización (el nativo devuelve todo como texto)
// ------------------------------------------------------------------

/** "150,00 mill. €" -> 150_000_000 | "500 mil €" -> 500_000 | "€75k" -> 75_000 */
export function parseValueToEur(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const text = raw.replace(/\u00a0/g, ' ').trim().toLowerCase();
  const match = text.match(/([\d][\d.,]*)/);
  if (!match) return null;

  const amount = Number(match[1].replace(/\./g, '').replace(',', '.'));
  if (Number.isNaN(amount)) return null;

  // "mill. €" (ranking) o "M€" (detailsuche) => millones.
  if (/(mill|mio|million|m\s*€|m$)/.test(text)) return Math.round(amount * 1_000_000);
  if (/(mil(?!\w*lon)|k\b|thousand)/.test(text)) return Math.round(amount * 1_000);
  return Math.round(amount);
}

export function parseAge(raw: string | null | undefined): number | null {
  const age = Number.parseInt((raw ?? '').trim(), 10);
  return Number.isNaN(age) ? null : age;
}

function normalizePlayer(raw: Partial<Player>): Player {
  const value = raw.value ?? '';
  return {
    name: raw.name ?? 'Sin nombre',
    age: raw.age ?? '',
    position: raw.position ?? '',
    club: raw.club ?? '',
    // Cachés viejas (v1) pueden no traer el campo: fallback legible.
    nationality: raw.nationality?.trim() ? raw.nationality : 'Desconocida',
    value,
    valueEur: parseValueToEur(value),
    photoUrl: raw.photoUrl ?? '',
    profileUrl: raw.profileUrl ?? '',
  };
}

function normalizeResponse(response: RankingResponse): RankingResult {
  return {
    players: (response.data.players ?? []).map(normalizePlayer),
    scrapedAt: response.data.scrapedAt ?? response.timestamp,
    fromCache: response.fromCache,
    stale: response.stale,
    error: response.error,
  };
}

// ------------------------------------------------------------------
// Caché TS (Preferences)
// ------------------------------------------------------------------

async function readTsCache(): Promise<StoredCache | null> {
  try {
    const { value } = await Preferences.get({ key: CACHE_KEY });
    if (!value) return null;
    const parsed = JSON.parse(value) as StoredCache;
    // Una caché con cero jugadores es una caché envenenada (éxito vacío de
    // una versión anterior): tratarla como si no existiera, para que el
    // error real se propague a la UI en vez de pintar "sin datos" eterno.
    if (!parsed?.data?.players?.length) return null;
    return {
      savedAt: parsed.savedAt,
      data: {
        ...parsed.data,
        players: parsed.data.players.map(normalizePlayer),
      },
    };
  } catch {
    return null;
  }
}

async function writeTsCache(data: RankingData): Promise<void> {
  const stored: StoredCache = { savedAt: Date.now(), data };
  await Preferences.set({ key: CACHE_KEY, value: JSON.stringify(stored) });
}

/** Lee solo la caché TS (pintado inmediato al abrir la app). */
export async function getCachedRanking(): Promise<RankingResult | null> {
  const cache = await readTsCache();
  if (!cache) return null;
  return {
    players: cache.data.players,
    scrapedAt: cache.data.scrapedAt,
    fromCache: true,
    stale: Date.now() - cache.savedAt > RANKING_TTL_MS,
  };
}

export async function clearRankingCache(): Promise<void> {
  await Preferences.remove({ key: CACHE_KEY });
}

// ------------------------------------------------------------------
// API principal
// ------------------------------------------------------------------

export interface GetRankingParams {
  forceRefresh?: boolean;
}

/**
 * Mensaje legible incluyendo el código del plugin si viene ("BLOCKED: ...",
 * "SCRAPING_ERROR: ..."), sin duplicar prefijos. Nunca se pierde el código:
 * la UI lo muestra tal cual para diagnóstico.
 */
function formatPluginError(error: unknown): string {
  const message =
    error instanceof Error
      ? error.message
      : 'No se pudo obtener el ranking de Transfermarkt.';
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && code.length > 0 && !message.startsWith(code)) {
    return `${code}: ${message}`;
  }
  return message;
}

/**
 * Obtiene el ranking: primero el nativo (que ya aplica su TTL de 24 h).
 * Si el nativo falla sin caché propia, sirve la caché TS.
 * Solo rechaza si no hay ningún dato en ninguna capa.
 */
export async function getRanking(
  params: GetRankingParams = {},
): Promise<RankingResult> {
  try {
    const response = await TransfermarktScraper.getRanking({
      forceRefresh: params.forceRefresh ?? false,
    });
    const result = normalizeResponse(response);

    if (result.players.length === 0) {
      // Éxito vacío del nativo (HTML cambiado, página de verificación, etc.):
      // tratarlo como error visible. El catch sirve la caché TS real si
      // existe; si no, rechaza y Home muestra el cartel de error.
      // NUNCA se cachea una lista vacía (envenenaría aperturas futuras).
      throw new Error(
        response.error ??
          'SCRAPING_ERROR: el scraper no devolvió jugadores (¿cambió el HTML de Transfermarkt?)',
      );
    }

    // Conservar copia TS del último estado bueno (incl. fallback stale).
    await writeTsCache({
      players: result.players,
      total: result.players.length,
      scrapedAt: result.scrapedAt,
    }).catch(() => undefined);

    return result;
  } catch (error) {
    // El error (con su código) siempre llega a la UI: o como `error` junto a
    // una caché TS con datos, o como rechazo sin caché. Nunca vacío silencioso.
    const message = formatPluginError(error);
    const cached = await getCachedRanking();
    if (cached && cached.players.length > 0) {
      return { ...cached, error: message };
    }
    throw new Error(message);
  }
}

/** true si el último scraping tiene menos de 24 h (no hace falta forzar). */
export function isFresh(scrapedAt: number | null): boolean {
  return scrapedAt !== null && Date.now() - scrapedAt < RANKING_TTL_MS;
}
