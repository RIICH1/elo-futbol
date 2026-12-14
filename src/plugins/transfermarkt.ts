import { registerPlugin } from '@capacitor/core';

import type {
  FetchMatchEventsOptions,
  FetchPlayerStatsOptions,
  FetchRecentMatchesOptions,
  MatchEventsResponse,
  PlayerStatsResponse,
  RecentMatchesResponse,
  TransfermarktScraperPlugin,
} from '../types/transfermarkt';

/**
 * Puente TS <-> nativo.
 *
 * El nativo se registra en MainActivity.kt (antes de crear el Bridge).
 * En web (sin Android) la llamada rechaza: el servicio de ranking
 * lo captura y sirve la caché de TypeScript si existe.
 */
export const TransfermarktScraper = registerPlugin<TransfermarktScraperPlugin>(
  'TransfermarktScraper',
);

/**
 * Stats de rendimiento de un jugador (página leistungsdatendetails).
 * El nativo normaliza la URL, aplica delay anti-bloqueo 4-8 s y caché 24 h.
 * En web (sin Android) la llamada rechaza, igual que getRanking.
 */
export function fetchPlayerStats(
  options: FetchPlayerStatsOptions,
): Promise<PlayerStatsResponse> {
  return TransfermarktScraper.fetchPlayerStats(options);
}

/**
 * Eventos de un partido (amonestaciones, penaltis fallados, cambios)
 * filtrados a jugadores argentinos. Sin UI por ahora: es la base de la
 * Fase 2 (ELO por eventos). El nativo loguea el resultado en Logcat.
 */
export function fetchMatchEvents(
  options: FetchMatchEventsOptions,
): Promise<MatchEventsResponse> {
  return TransfermarktScraper.fetchMatchEvents(options);
}

/** URLs de reportes de los últimos partidos jugados de un club. */
export function fetchRecentMatches(
  options: FetchRecentMatchesOptions,
): Promise<RecentMatchesResponse> {
  return TransfermarktScraper.fetchRecentMatches(options);
}
