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

export interface GetRankingOptions {
  /**
   * true => ignora la caché fresca de 24 h y vuelve a scrapear.
   * Usar solo ante acción explícita del usuario (confirmada en la UI).
   */
  forceRefresh?: boolean;
}

export interface TransfermarktScraperPlugin {
  getRanking(options?: GetRankingOptions): Promise<RankingResponse>;
}
