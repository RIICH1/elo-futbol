/**
 * Tipos compartidos entre el plugin nativo (Kotlin) y el frontend.
 * Deben coincidir campo a campo con TransfermarktScraperPlugin.kt
 */
export interface Player {
  name: string;
  /** Edad como texto ("24"). El parseo numérico se hace en el servicio. */
  age: string;
  position: string;
  /**
   * Categoría estricta de puesto ("Arquero", "Pivote", "Mediocentro", … u
   * "Otro"): la "liga" del jugador para el cálculo Glicko. La calcula el
   * nativo; el servicio la deriva del texto crudo para cachés viejas.
   */
  normalizedPosition: string;
  club: string;
  /** URL del perfil del club (…/startseite/verein/{id}). "" si no se pudo extraer. */
  clubUrl: string;
  /** URL del escudo del club (CDN de TM, variante medium). "" si no se pudo extraer. */
  clubLogoUrl: string;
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

/** Evento de partido (reporte spielbericht) de un jugador argentino. */
export interface MatchEvent {
  type: 'yellow_card' | 'red_card' | 'missed_penalty' | 'substitution' | string;
  /** Minuto del evento ("26'", "90+3'") o "" si no se pudo determinar. */
  minute: string;
  playerName: string;
  playerId: string;
  playerUrl: string;
  team: string;
  teamSide: 'home' | 'away' | string;
  /** Texto crudo del evento tal como lo muestra TM. */
  detail: string;
  /** Solo cambios: quién entró/salió. */
  playerIn?: string;
  playerInId?: string;
  playerOut?: string;
  playerOutId?: string;
  /** URL del partido del que salió el evento (lo agrega la orquestación TS). */
  matchUrl?: string;
}

export interface MatchEventsData {
  matchUrl: string;
  /** Cabecera del partido para el ELO de equipos (ausente en cachés viejas). */
  matchId?: string;
  homeTeamId?: string;
  homeTeamName?: string;
  awayTeamId?: string;
  awayTeamName?: string;
  /** -1 si el partido aún no se jugó / no se pudo leer el marcador. */
  homeGoals?: number;
  awayGoals?: number;
  /** Fecha ISO yyyy-MM-dd del partido ("" si no se pudo leer). */
  matchDate?: string;
  /** Solo eventos de argentinos (filtrados por ID contra el ranking). */
  events: MatchEvent[];
  total: number;
  /** Eventos totales parseados del partido (sin filtrar). */
  totalFound: number;
  scrapedAt: number;
}

export interface MatchEventsResponse {
  data: MatchEventsData;
  fromCache: boolean;
  stale: boolean;
  error?: string;
  timestamp: number;
}

export interface FetchMatchEventsOptions {
  /** URL del reporte (ej. .../spielbericht/index/spielbericht/984055). */
  url: string;
  forceRefresh?: boolean;
}

export interface RecentMatchesData {
  clubUrl: string;
  spielplanUrl: string;
  /** URLs de reportes spielbericht de los últimos partidos jugados, en orden cronológico. */
  matches: string[];
  total: number;
  scrapedAt: number;
}

export interface RecentMatchesResponse {
  data: RecentMatchesData;
  fromCache: boolean;
  stale: boolean;
  error?: string;
  timestamp: number;
}

export interface FetchRecentMatchesOptions {
  /** URL del perfil del club o de su spielplan. */
  clubUrl: string;
  /** Cantidad de partidos recientes (def. 3, máx. 10 en el nativo). */
  limit?: number;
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
  fetchMatchEvents(options: FetchMatchEventsOptions): Promise<MatchEventsResponse>;
  fetchRecentMatches(options: FetchRecentMatchesOptions): Promise<RecentMatchesResponse>;
}
