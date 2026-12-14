import { Preferences } from '@capacitor/preferences';

import { TransfermarktScraper } from '../plugins/transfermarkt';
import type {
  MatchEvent,
  Player,
  PlayerStatsData,
  RankingData,
  RankingResponse,
} from '../types/transfermarkt';
import {
  calcularBonusJugador,
  getTeamElo,
  guardarEloJugador,
  procesarPartido,
} from './elo.service';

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

/**
 * Espejo TS de `normalizePosition` del plugin Kotlin (el nativo manda;
 * esto solo deriva la categoría para cachés anteriores al campo nuevo).
 * El orden específico→genérico es el mismo: "Mediocentro ofensivo" no debe
 * caer en "Mediocentro" ni "Mediocentro defensivo" en "Mediocentro".
 */
export function normalizePosition(raw: string | null | undefined): string {
  const p = (raw ?? '').toLowerCase();
  if (!p.trim()) return 'Otro';
  if (p.includes('portero') || p.includes('arquero') || p.includes('guardameta')) return 'Arquero';
  if (p.includes('lateral izquierdo') || p.includes('lateral izq')) return 'Lateral Izquierdo';
  if (p.includes('lateral derecho') || p.includes('lateral der')) return 'Lateral Derecho';
  if (p.includes('mediocentro ofensivo') || p.includes('enganche') || p.includes('mediapunta')) return 'Mediocentro Ofensivo';
  if (p.includes('extremo izquierdo') || p.includes('extremo izq')) return 'Extremo Izquierdo';
  if (p.includes('extremo derecho') || p.includes('extremo der')) return 'Extremo Derecho';
  if (p.includes('delantero centro') || p.includes('ariete') || p.includes('centrodelantero')) return 'Delantero Centro';
  if (p.includes('pivote') || p.includes('mediocentro defensivo')) return 'Pivote';
  if (p.includes('defensa central') || p.includes('defensa')) return 'Defensa Central';
  if (p.includes('mediocentro') || p.includes('centrocampista')) return 'Mediocentro';
  return 'Otro';
}

function normalizePlayer(raw: Partial<Player>): Player {
  const value = raw.value ?? '';
  const position = raw.position ?? '';
  return {
    name: raw.name ?? 'Sin nombre',
    age: raw.age ?? '',
    position,
    normalizedPosition: raw.normalizedPosition?.trim()
      ? raw.normalizedPosition
      : normalizePosition(position),
    club: raw.club ?? '',
    clubUrl: raw.clubUrl ?? '',
    clubLogoUrl: raw.clubLogoUrl ?? '',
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
      // stale=true: la UI muestra el banner "Modo Offline" sobre estos
      // datos guardados en Preferences (persistidos entre cierres).
      return { ...cached, stale: true, error: message };
    }
    throw new Error(message);
  }
}

/** true si el último scraping tiene menos de 24 h (no hace falta forzar). */
export function isFresh(scrapedAt: number | null): boolean {
  return scrapedAt !== null && Date.now() - scrapedAt < RANKING_TTL_MS;
}

// ---------------------------------------------------------------------
/** Estadísticas agregadas de rendimiento del jugador (nativo, con caché). */
export async function getPlayerStats(player: Player): Promise<PlayerStatsData> {
  const response = await TransfermarktScraper.fetchPlayerStats({
    playerUrl: player.profileUrl,
  });
  return response.data;
}

// Fase 2: club del jugador -> últimos partidos -> eventos de esos partidos.
// De paso procesa cada resultado en el ELO de equipos (SQLite) y calcula
// el ELO del jugador (equipo + bonus por eventos). Lento a propósito
// (delays anti-bloqueo en cada petición nativa); desde el botón
// "Sincronizar Historial" de Home, en segundo plano.
// ---------------------------------------------------------------------

export interface PlayerRecentEventsSummary {
  playerName: string;
  playerId: string;
  clubUrl: string;
  matchesChecked: string[];
  /** Partidos efectivamente procesados en el ELO de equipos en esta sync. */
  processedMatches: number;
  events: MatchEvent[];
  /** Cantidad de eventos por tipo (yellow_card, missed_penalty, …). */
  countsByType: Record<string, number>;
  /** ELO del club tras procesar (0 si no se pudo resolver el equipo). */
  teamId: number;
  teamElo: number;
  bonus: number;
  /** ELO del jugador = equipo + bonus por eventos. */
  playerElo: number;
}

export async function fetchPlayerRecentEvents(
  player: Player,
  limit = 3,
): Promise<PlayerRecentEventsSummary> {
  if (!player.clubUrl) {
    throw new Error(
      'SCRAPING_ERROR: el jugador no tiene clubUrl (actualizá el ranking para obtenerla)',
    );
  }
  const playerId = /spieler\/(\d+)/.exec(player.profileUrl)?.[1] ?? '';

  const recent = await TransfermarktScraper.fetchRecentMatches({
    clubUrl: player.clubUrl,
    limit,
  });

  const events: MatchEvent[] = [];
  let processedMatches = 0;
  for (const matchUrl of recent.data.matches) {
    const match = await TransfermarktScraper.fetchMatchEvents({ url: matchUrl });
    const d = match.data;

    // ELO real de equipos: procesar el resultado (idempotente en SQLite).
    // Si el partido ya estaba, no vuelve a mover el ELO.
    if (
      d.matchId &&
      d.homeTeamId &&
      d.awayTeamId &&
      (d.homeGoals ?? -1) >= 0 &&
      (d.awayGoals ?? -1) >= 0
    ) {
      try {
        const r = await procesarPartido({
          matchId: d.matchId,
          homeTeamId: d.homeTeamId,
          homeTeamName: d.homeTeamName ?? '',
          awayTeamId: d.awayTeamId,
          awayTeamName: d.awayTeamName ?? '',
          homeGoals: d.homeGoals ?? -1,
          awayGoals: d.awayGoals ?? -1,
          date: d.matchDate ?? '',
        });
        if (!r.yaProcesado) processedMatches += 1;
      } catch (e) {
        console.warn('[EloFutbol] procesarPartido falló para', matchUrl, e);
      }
    }

    for (const ev of match.data.events) {
      const own =
        (playerId !== '' && ev.playerId === playerId) ||
        ev.playerInId === playerId ||
        ev.playerOutId === playerId;
      if (own) events.push({ ...ev, matchUrl });
    }
  }

  const countsByType: Record<string, number> = {};
  for (const ev of events) {
    countsByType[ev.type] = (countsByType[ev.type] ?? 0) + 1;
  }

  // ELO del jugador: solo el propio (basado en sus eventos), NO hereda el
  // del equipo. Arranca en 0 y se modula por amarillas/rojas/penales/cambios.
  const teamId = Number(/\/verein\/(\d+)/.exec(player.clubUrl)?.[1] ?? NaN);
  const teamElo = Number.isNaN(teamId) ? 0 : await getTeamElo(teamId);
  const bonus = calcularBonusJugador(events, playerId);
  const playerElo = Math.round(bonus);
  if (playerId && !Number.isNaN(teamId)) {
    await guardarEloJugador(playerId, {
      elo: playerElo,
      teamId,
      teamElo: Math.round(teamElo * 10) / 10,
      bonus,
      updatedAt: Date.now(),
    });
  }

  const summary: PlayerRecentEventsSummary = {
    playerName: player.name,
    playerId,
    clubUrl: player.clubUrl,
    matchesChecked: recent.data.matches,
    processedMatches,
    events,
    countsByType,
    teamId: Number.isNaN(teamId) ? 0 : teamId,
    teamElo,
    bonus,
    playerElo,
  };
  // Diagnóstico visible en Logcat (Capacitor/Console):
  // ej. [EloFutbol] Julián Álvarez … ELO equipo 1484 bonus +2 -> 1486
  console.log(
    `[EloFutbol] ${player.name} en los últimos ${recent.data.matches.length} partidos: ` +
      `${JSON.stringify(countsByType)} eventos — ${events
        .map((e) => `${e.type} ${e.minute} ${e.detail}`)
        .join(' | ')} || ELO equipo ${teamElo.toFixed(1)} bonus ${bonus >= 0 ? '+' : ''}${bonus} -> jugador ${playerElo}`,
  );
  return summary;
}
