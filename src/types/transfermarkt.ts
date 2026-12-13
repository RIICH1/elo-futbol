/**
 * Tipos compartidos entre el plugin nativo (Kotlin) y el frontend.
 * Deben coincidir campo a campo con TransfermarktScraperPlugin.kt
 */
export interface Player {
  name: string;
  /** Edad como texto ("24"). El parseo numérico se hace en el servicio. */
  age: string;
  position: string;
  club: string;
  /** Nacionalidad (title de la bandera en TM). "Desconocida" si no se pudo leer. */
  nationality: string;
  /** Valor tal como lo muestra TM, ej: "150,00 mill. €" o "500 mil €". */
  value: string;
  /** Valor numérico en euros (lo calcula ranking.service). null si no parsea. */
  valueEur: number | null;
  photoUrl: string;
  profileUrl: string;
}

export interface RankingData {
  players: Player[];
  total: number;
  /** Epoch ms del scraping (o de la caché nativa). */
  scrapedAt: number;
}

/** Respuesta del plugin nativo. */
export interface RankingResponse {
  data: RankingData;
  /** true si vino de la caché nativa (sin tocar la red). */
  fromCache: boolean;
  /** true si es caché vencida servida como fallback tras un bloqueo/error. */
  stale: boolean;
  /** Mensaje de error cuando fromCache=true por fallback. */
  error?: string;
  timestamp: number;
}

/** Una fila de la tabla de rendimiento (leistungsdatendetails) del perfil. */
export interface PlayerStat {
  competition: string;
  /** Textos tal como los muestra TM ("-", "1.983"): el parseo numérico es de la UI/servicio. */
  matches: string;
  goals: string;
  assists: string;
  minutes: string;
}

export interface PlayerStatsData {
  /** URL efectiva de rendimiento ya normalizada por el nativo (…/plus/1). */
  playerUrl: string;
  stats: PlayerStat[];
  total: number;
  /** Epoch ms del scraping de stats (o de la caché nativa). */
  scrapedAt: number;
}

/** Respuesta del plugin nativo para fetchPlayerStats (misma envoltura que el ranking). */
export interface PlayerStatsResponse {
  data: PlayerStatsData;
  fromCache: boolean;
  stale: boolean;
  error?: string;
  timestamp: number;
}

export interface FetchPlayerStatsOptions {
  /** URL del perfil del jugador (ej. …/profil/spieler/576028) o de rendimiento. */
  playerUrl: string;
  /**
   * true => ignora la caché fresca de 24 h de stats y vuelve a scrapear
   * (el nativo igual aplica el delay anti-bloqueo de 4-8 s).
   */
  forceRefresh?: boolean;
}

export interface GetRankingOptions {
  /**
   * true => ignora la caché fresca de 24 h y vuelve a scrapear.
   * Usar solo ante acción explícita del usuario (confirmada en la UI).
   */
  forceRefresh?: boolean;
}

export interface TransfermarktScraperPlugin {
  getRanking(options?: GetRankingOptions): Promise<RankingResponse>;
  fetchPlayerStats(options: FetchPlayerStatsOptions): Promise<PlayerStatsResponse>;
}
