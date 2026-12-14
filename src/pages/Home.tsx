import {
  IonAlert,
  IonBadge,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonItem,
  IonLabel,
  IonList,
  IonPage,
  IonRefresher,
  IonRefresherContent,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonText,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import { personCircleOutline, refreshOutline } from 'ionicons/icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';

import {
  getCachedRanking,
  getRanking,
  isFresh,
  parseAge,
} from '../services/ranking.service';
import {
  AVAILABLE_HISTORICAL_YEARS,
  eloAlCierreDeAnio,
  getAllTeamElos,
  getAllPlayerElos,
  getAllTeams,
  getHistoricoJugadores,
  getLigasHistorico,
  importarHistorialAnual,
  getStoredPlayerElos,
  getTeamEloHistory,
  type HistoricoJugador,
  type HistoricoLiga,
  type StoredPlayerElo,
  type TeamEloPoint,
  type TeamSummary,
} from '../services/elo.service';
import PlayerDetail from './PlayerDetail';
import type { Player } from '../types/transfermarkt';

import './Home.css';

type SortKey = 'value' | 'age' | 'name';

/**
 * Ligas por puesto específico (categorías estrictas del cálculo Glicko).
 * `value` es el `normalizedPosition` del jugador; `label` es lo que ve el
 * usuario ("Arqueros" → categoría "Arquero"). Sin opción general: la app
 * siempre muestra una sola liga, arrancando en DEFAULT_POSITION.
 */
const DEFAULT_POSITION = 'Delantero Centro';

const POSITION_FILTERS: ReadonlyArray<{ label: string; value: string }> = [
  { label: 'Arqueros', value: 'Arquero' },
  { label: 'Lateral Izquierdo', value: 'Lateral Izquierdo' },
  { label: 'Lateral Derecho', value: 'Lateral Derecho' },
  { label: 'Defensa Central', value: 'Defensa Central' },
  { label: 'Pivote', value: 'Pivote' },
  { label: 'Mediocentro', value: 'Mediocentro' },
  { label: 'Mediocentro Ofensivo', value: 'Mediocentro Ofensivo' },
  { label: 'Extremo Izquierdo', value: 'Extremo Izquierdo' },
  { label: 'Extremo Derecho', value: 'Extremo Derecho' },
  { label: 'Delantero Centro', value: 'Delantero Centro' },
];

function formatDate(ts: number | null): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// --------------------------------------------------------------------
// Fila de jugador (con fallback de foto)
// --------------------------------------------------------------------

const PlayerRow: React.FC<{
  player: Player;
  rank: number;
  elo: number;
  onOpen: (player: Player) => void;
}> = ({ player, rank, elo, onOpen }) => {
  const [imgError, setImgError] = useState(false);
  const [photoSrc, setPhotoSrc] = useState(player.photoUrl);
  const [clubSrc, setClubSrc] = useState(player.clubLogoUrl);
  const [clubImgError, setClubImgError] = useState(false);

  // La fila puede reutilizarse para otro jugador al cambiar de liga:
  // resetear imagen/fallbacks cuando cambian las URLs del jugador actual.
  useEffect(() => {
    setPhotoSrc(player.photoUrl);
    setImgError(false);
    setClubSrc(player.clubLogoUrl);
    setClubImgError(false);
  }, [player.photoUrl, player.clubLogoUrl]);

  // Cadena de fallback de resolución: medium (nativo) → small/verysmall.
  const photoFallback = player.photoUrl.replace('/portrait/medium/', '/portrait/small/');
  const showPhoto = photoSrc.length > 0 && !imgError;
  const clubFallback = player.clubLogoUrl.replace('/wappen/medium/', '/wappen/verysmall/');
  const showClubLogo = clubSrc.length > 0 && !clubImgError;
  const nationality = player.nationality?.trim() || 'Desconocida';

  return (
    <IonItem
      className="player-card"
      lines="none"
      button
      detail={false}
      onClick={() => onOpen(player)}
    >
      <span className="rank-tag">#{rank}</span>
      <div slot="start" className="photo-wrap">
        {showPhoto ? (
          <img
            className="player-photo"
            src={photoSrc}
            alt={player.name}
            loading="lazy"
            onError={() => {
              if (photoSrc !== photoFallback) setPhotoSrc(photoFallback);
              else setImgError(true);
            }}
          />
        ) : (
          <IonIcon
            icon={personCircleOutline}
            style={{ width: '64px', height: '64px', fontSize: '52px', color: '#81C784' }}
          />
        )}
        {showClubLogo && (
          <img
            className="club-shield-badge"
            src={clubSrc}
            alt=""
            loading="lazy"
            onError={() => {
              if (clubSrc !== clubFallback) setClubSrc(clubFallback);
              else setClubImgError(true);
            }}
          />
        )}
      </div>

      <IonLabel>
        <h2 style={{ color: '#F5FBF5', fontWeight: 700, fontSize: '17px' }}>{player.name}</h2>
        <p style={{ color: '#B9D8BC' }}>
          {player.normalizedPosition}
          {player.age ? ` • ${player.age} años` : ' • Edad s/d'}
        </p>
        {player.club && (
          <p
            style={{
              color: '#B9D8BC',
              display: 'flex',
              alignItems: 'center',
              overflow: 'hidden',
              whiteSpace: 'nowrap',
              textOverflow: 'ellipsis',
            }}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {player.club}
              {player.value ? ` • ${player.value}` : ''}
            </span>
          </p>
        )}
        <div style={{ marginTop: '4px' }}>
          <IonBadge color={nationality === 'Desconocida' ? 'medium' : 'success'}>
            {nationality}
          </IonBadge>
        </div>
      </IonLabel>

      <div
        slot="end"
        style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}
      >
        <div
          className={`elo-badge ${elo > 0 ? 'positive' : elo < 0 ? 'negative' : 'neutral'}`}
          title="ELO del jugador = ELO de su club + bonus por eventos (SQLite)"
        >
          <span className="elo-value">{elo}</span>
          <span className="elo-label">ELO</span>
        </div>
      </div>
    </IonItem>
  );
};

// --------------------------------------------------------------------
// Pantalla principal
// --------------------------------------------------------------------

const Home: React.FC = () => {
  const location = useLocation();
  const [players, setPlayers] = useState<Player[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [stale, setStale] = useState(false);
  const [scrapedAt, setScrapedAt] = useState<number | null>(null);
  const [confirmForceOpen, setConfirmForceOpen] = useState(false);
  const [teamElos, setTeamElos] = useState<Record<number, number>>({});
  const [playerElos, setPlayerElos] = useState<Record<string, number>>({});
  const [teamsList, setTeamsList] = useState<TeamSummary[]>([]);
  const [expandedLigas, setExpandedLigas] = useState<Set<string>>(new Set());
  const [importStatus, setImportStatus] = useState<string>('');
  const [viewMode, setViewMode] = useState<'jugadores' | 'equipos' | 'selecciones'>('selecciones');
  const [selectedYear, setSelectedYear] = useState<number>(2025);
  const [storedElos, setStoredElos] = useState<Record<string, StoredPlayerElo>>({});
  const [teamFilter, setTeamFilter] = useState('');
  const [yearFilter, setYearFilter] = useState('');
  const [teamPoints, setTeamPoints] = useState<TeamEloPoint[]>([]);
  const [selectedPlayer, setSelectedPlayer] = useState<Player | null>(null);
  const [historicoJugadores, setHistoricoJugadores] = useState<HistoricoJugador[]>([]);
  const [historicoLigas, setHistoricoLigas] = useState<HistoricoLiga[]>([]);
  const [historicoEquipos, setHistoricoEquipos] = useState<TeamSummary[]>([]);

  const [search, setSearch] = useState('');
  const [positionFilter, setPositionFilter] = useState<string>(DEFAULT_POSITION);
  const [sortBy, setSortBy] = useState<SortKey>('value');

  useEffect(() => {
    void (async () => {
      const pElos = await getAllPlayerElos(selectedYear);
      setPlayerElos(pElos);
    })();
  }, [selectedYear]);

  const loadElos = async (): Promise<void> => {
    const [teams, stored, allTeams, pElos] = await Promise.all([
      getAllTeamElos(),
      getStoredPlayerElos(),
      getAllTeams(),
      getAllPlayerElos(selectedYear),
    ]);
    setTeamElos(teams);
    setStoredElos(stored);
    setTeamsList(allTeams);
    setPlayerElos(pElos);
  };

  const applyResult = (result: Awaited<ReturnType<typeof getRanking>>) => {
    setPlayers(result.players);
    setScrapedAt(result.scrapedAt);
    setFromCache(result.fromCache);
    setStale(result.stale);
    setErrorMsg(result.error ?? null);
  };

  const loadingRef = useRef(false);

  // Sincronizar viewMode con el query param ?view= de la URL (bottom nav).
  // Sin query se respeta el default 'selecciones' (no se fuerza 'jugadores').
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const v = params.get('view');
    if (v === 'equipos' || v === 'selecciones' || v === 'jugadores') {
      setViewMode(v);
    }
  }, [location.search]);

  const load = async (forceRefresh: boolean): Promise<void> => {
    // Anti doble toque / anti martillo: una sola petición en curso.
    if (loadingRef.current) return;
    loadingRef.current = true;
    setRefreshing(forceRefresh);

    try {
      const result = await getRanking({ forceRefresh });
      applyResult(result);
    } catch (error) {
      // Incluir el código del plugin (BLOCKED, SCRAPING_ERROR…) si viene,
      // para que el cartel sea diagnóstico y no un genérico "sin datos".
      const message =
        error instanceof Error
          ? error.message
          : 'No se pudo obtener el ranking. Revisá tu conexión e intentá de nuevo.';
      const code = (error as { code?: unknown } | null)?.code;
      setErrorMsg(
        typeof code === 'string' && code.length > 0 && !message.startsWith(code)
          ? `${code}: ${message}`
          : message,
      );
    } finally {
      loadingRef.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  };

  // Al abrir: caché TS al instante + llamada normal (el nativo
  // devuelve su caché de 24 h sin tocar la red si está fresca).
  useEffect(() => {
    let cancelled = false;
     (async () => {
       // Importar historial anual primero (para que playerElos tenga datos).
       const r = await importarHistorialAnual(2025);
       setImportStatus(
         r
           ? `Importados ${r.equipos} equipos, ${r.jugadores} jugadores, ${r.ligas} ligas`
           : 'Sin datos de 2025',
       );
       const [ligas, histJugadores] = await Promise.all([
         getLigasHistorico(2025),
         getHistoricoJugadores(2025),
       ]);
       setHistoricoLigas(ligas);
       setHistoricoJugadores(histJugadores);
       setHistoricoEquipos(await getAllTeams());
       const cached = await getCachedRanking();
       if (!cancelled && cached) applyResult(cached);
       await loadElos();
       await load(false);
     })();
    return () => {
      cancelled = true;
    };
    // load/applyResult son estables en la práctica para este montaje único.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const teams = useMemo(() => {
    const byUrl = new Map<
      string,
      { clubUrl: string; label: string; clubId: number; logoUrl: string }
    >();
    for (const p of players) {
      if (p.clubUrl && !byUrl.has(p.clubUrl)) {
        byUrl.set(p.clubUrl, {
          clubUrl: p.clubUrl,
          label: p.club || p.clubUrl,
          clubId: Number(/\/verein\/(\d+)/.exec(p.clubUrl)?.[1] ?? NaN),
          logoUrl: p.clubLogoUrl,
        });
      }
    }
    return [...byUrl.values()].sort((a, b) => a.label.localeCompare(b.label, 'es'));
  }, [players]);

  const selectedTeam = teams.find((t) => t.clubUrl === teamFilter);

  useEffect(() => {
    if (!teamFilter || !selectedTeam || Number.isNaN(selectedTeam.clubId)) {
      setTeamPoints([]);
      return undefined;
    }
    let cancelled = false;
    getTeamEloHistory(selectedTeam.clubId)
      .then((points) => {
        if (!cancelled) setTeamPoints(points);
      })
      .catch(() => {
        if (!cancelled) setTeamPoints([]);
      });
    return () => {
      cancelled = true;
    };
  }, [teamFilter, selectedTeam]);

  const yearOptions = useMemo(() => {
    const years = new Set<string>();
    teamPoints.forEach((pt) => {
      if (pt.fecha) years.add(pt.fecha.slice(0, 4));
    });
    years.add(String(new Date().getFullYear()));
    return [...years].sort().reverse();
  }, [teamPoints]);

  const visiblePlayers = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = players.filter((p) => {
      const matchesSearch =
        query.length === 0 ||
        p.name.toLowerCase().includes(query) ||
        p.club.toLowerCase().includes(query) ||
        (p.nationality ?? '').toLowerCase().includes(query);
      const matchesPosition = p.normalizedPosition === positionFilter;
      const matchesTeam = teamFilter === '' || p.clubUrl === teamFilter;
      return matchesSearch && matchesPosition && matchesTeam;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'value') {
        return (b.valueEur ?? -1) - (a.valueEur ?? -1);
      }
      if (sortBy === 'age') {
        return (parseAge(a.age) ?? 999) - (parseAge(b.age) ?? 999);
      }
      return a.name.localeCompare(b.name, 'es');
    });
  }, [players, search, positionFilter, teamFilter, sortBy]);

  const hasData = players.length > 0;
  const fresh = isFresh(scrapedAt);
  // Datos guardados mostrados porque la red/el scraper falló esta vez.
  const showOfflineBanner = hasData && stale && !!errorMsg;

  // Botón manual: si los datos tienen <24 h, confirmar antes de
  // forzar un scraping nuevo contra Transfermarkt.
  const handleManualRefresh = () => {
    if (hasData && fresh) {
      setConfirmForceOpen(true);
    } else {
      void load(true);
    }
  };

  // ELO a mostrar: el persistido por jugador si existe; si no, el del
  // club (SQLite) derivado del clubUrl; base 1500 sin datos todavía.
  const displayElo = (p: Player): number => {
    // Preferir ELO histórico importado (2025) por nombre.
    if (playerElos[p.name] != null) return Math.round(playerElos[p.name]);
    const playerId = /spieler\/(\d+)/.exec(p.profileUrl)?.[1] ?? '';
    const stored = storedElos[playerId];
    if (stored) return stored.elo;
    const clubId = Number(/\/verein\/(\d+)/.exec(p.clubUrl)?.[1] ?? NaN);
    return Number.isNaN(clubId) ? 0 : Math.round(teamElos[clubId] ?? 0);
  };

  // Sincroniza historial del primer jugador visible: procesa los últimos
  // partidos de su club en el ELO de equipos (SQLite) y persiste su ELO.
  // Sincroniza historial removido (offline-first).

  const handlePullRefresh = async (event: {
    detail: { complete: () => void };
  }) => {
    await load(true); // gesto explícito del usuario = confirmación
    event.detail.complete();
  };

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar className="home-toolbar">
          <IonTitle>Elo Futbol</IonTitle>
          <IonButtons slot="end">
            <IonButton
              onClick={handleManualRefresh}
              disabled={loading || refreshing}
              aria-label="Actualizar ranking"
            >
              {refreshing ? (
                <IonSpinner name="crescent" color="success" />
              ) : (
                <IonIcon slot="icon-only" icon={refreshOutline} />
              )}
            </IonButton>
          </IonButtons>
        </IonToolbar>
      </IonHeader>

        <IonContent className="home-content">
        <IonRefresher slot="fixed" onIonRefresh={handlePullRefresh}>
          <IonRefresherContent />
        </IonRefresher>

        <div style={{ padding: '8px 16px 0', display: 'flex', justifyContent: 'flex-end' }}>
          <IonSelect
            className="home-select"
            value={selectedYear}
            onIonChange={(e) => setSelectedYear(Number(e.detail.value))}
            interface="popover"
            style={{ maxWidth: '100px' }}
          >
            {AVAILABLE_HISTORICAL_YEARS.map((y) => (
              <IonSelectOption key={y} value={y}>
                Año {y}
              </IonSelectOption>
            ))}
          </IonSelect>
        </div>

        <div style={{ padding: '16px' }}>
          <div style={{ marginBottom: '8px', fontSize: '12px', color: '#B9D8BC' }}>
            Mostrando {selectedYear === 2025 ? historicoJugadores.length : Object.keys(playerElos).length} jugadores de {selectedYear}
            {selectedYear === 2025
              ? ` · ${historicoEquipos.length} equipos`
              : ''}
            {importStatus ? ` · ${importStatus}` : ''}
          </div>
          {/* Estado de caché / actualización */}
          <div style={{ marginBottom: '12px', fontSize: '13px', color: '#C8E6C9' }}>
            <div>
              Última actualización: <strong>{formatDate(scrapedAt)}</strong>
            </div>
            <div style={{ marginTop: '4px', display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {hasData && fromCache && !stale && (
                <IonBadge color="medium">Caché activa (24 h)</IonBadge>
              )}
              {hasData && stale && (
                <IonBadge color="warning">Datos vencidos — se muestra caché</IonBadge>
              )}
              {hasData && !fromCache && <IonBadge color="success">Actualizado recién</IonBadge>}
            </div>
            {errorMsg && (
              <div style={{ marginTop: '6px', color: '#FF8A80' }}>{errorMsg}</div>
            )}
            {showOfflineBanner && (
              <div className="offline-banner" role="status">
                Modo Offline - Mostrando datos guardados
              </div>
            )}
          </div>

          {/* Controles */}
          {/* Botones de actualización removidos de la vista histórica (offline). */}


          <div style={{ color: '#B9D8BC', fontSize: '12px', marginBottom: '4px' }}>Buscar</div>
          <input
            className="home-native-input"
            type="search"
            placeholder="Jugador o club"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '12px',
              marginTop: '8px',
              marginBottom: '12px',
            }}
          >
            <IonSelect
              className="home-select"
              label="Posición"
              labelPlacement="stacked"
              value={positionFilter}
              onIonChange={(e) => setPositionFilter(e.detail.value ?? DEFAULT_POSITION)}
              interface="popover"
            >
              {POSITION_FILTERS.map((f) => (
                <IonSelectOption key={f.label} value={f.value}>
                  {f.label}
                </IonSelectOption>
              ))}
            </IonSelect>

            <IonSelect
              className="home-select"
              label="Ordenar por"
              labelPlacement="stacked"
              value={sortBy}
              onIonChange={(e) => setSortBy(e.detail.value as SortKey)}
              interface="popover"
            >
              <IonSelectOption value="value">Valor de mercado</IonSelectOption>
              <IonSelectOption value="age">Edad (menor primero)</IonSelectOption>
              <IonSelectOption value="name">Nombre</IonSelectOption>
            </IonSelect>
          </div>

          {/* Filtro por equipo y año (ELO histórico) */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '12px',
              marginBottom: '12px',
            }}
          >
            <IonSelect
              className="home-select"
              label="Equipo"
              labelPlacement="stacked"
              value={teamFilter}
              onIonChange={(e) => setTeamFilter(e.detail.value ?? '')}
              interface="popover"
            >
              <IonSelectOption value="">Todos los clubes</IonSelectOption>
              {teams.map((t) => (
                <IonSelectOption key={t.clubUrl} value={t.clubUrl}>
                  {t.label}
                </IonSelectOption>
              ))}
            </IonSelect>

            <IonSelect
              className="home-select"
              label="Año (ELO)"
              labelPlacement="stacked"
              value={yearFilter}
              onIonChange={(e) => setYearFilter(e.detail.value ?? '')}
              interface="popover"
              disabled={!selectedTeam}
            >
              {yearOptions.map((y) => (
                <IonSelectOption key={y} value={y}>
                  {y}
                </IonSelectOption>
              ))}
            </IonSelect>
          </div>

          {selectedTeam && (
            <div className="team-elo-banner">
              {selectedTeam.logoUrl && <img src={selectedTeam.logoUrl} alt="" />}
              <span>
                {selectedTeam.label} · ELO{' '}
                {yearFilter
                  ? Math.round(
                      eloAlCierreDeAnio(
                        teamPoints,
                        yearFilter,
                        teamElos[selectedTeam.clubId] ?? 1500,
                      ),
                    )
                  : Math.round(teamElos[selectedTeam.clubId] ?? 1500)}
                {yearFilter ? ` (cierre ${yearFilter})` : ''}
              </span>
            </div>
          )}

          {/* Lista / estados */}
          {viewMode === 'selecciones' ? (
            <div style={{ padding: '16px' }}>
              <div className="player-card" style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <img src="https://img.a.transfermarkt.technology/wappen/small/3439.png?lm=1" alt="Argentina" style={{ width: '48px', height: '48px' }} />
                <div style={{ flex: 1 }}>
                  <h2 style={{ color: '#F5FBF5', margin: 0 }}>Selección Argentina</h2>
                  <p style={{ color: '#B9D8BC', margin: 0 }}>ELO 0</p>
                </div>
                <div className="elo-badge neutral"><span className="elo-value">0</span><span className="elo-label">ELO</span></div>
              </div>
              <h3 style={{ color: '#EAF7EA', marginTop: '16px' }}>Ligas del país</h3>
              {(historicoLigas.length > 0
                ? historicoLigas
                : [
                    { nombre: 'Liga Profesional', torneos: ['Torneo Apertura', 'Torneo Clausura'] },
                    { nombre: 'Primera Nacional', torneos: [] },
                  ]
              ).map((liga: HistoricoLiga) => (
                <div key={liga.nombre} className="player-card" style={{ padding: '12px 16px', marginBottom: '8px' }}>
                  <div
                    style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer' }}
                    onClick={() => {
                      setExpandedLigas((prev) => {
                        const next = new Set(prev);
                        if (next.has(liga.nombre)) next.delete(liga.nombre);
                        else next.add(liga.nombre);
                        return next;
                      });
                    }}
                  >
                    <span style={{ color: '#EAF7EA', fontWeight: 600 }}>{liga.nombre}</span>
                    <span style={{ color: '#B9D8BC' }}>{expandedLigas.has(liga.nombre) ? '▾' : '▸'}</span>
                  </div>
                  {expandedLigas.has(liga.nombre) && liga.torneos.length > 0 && (
                    <div style={{ marginTop: '8px', paddingLeft: '12px', borderLeft: '2px solid rgba(129,199,132,0.4)' }}>
                      {liga.torneos.map((t) => (
                        <div key={t} style={{ color: '#B9D8BC', padding: '4px 0' }}>{t}</div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : viewMode === 'jugadores' ? (loading && !hasData ? (
            <div style={{ padding: '8px 0' }}>
              <div style={{ textAlign: 'center', padding: '8px 0 16px', color: '#B9D8BC' }}>
                Cargando ranking…
              </div>
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="skel-card">
                  <div className="skel skel-circle" />
                  <div className="skel-lines">
                    <div className="skel skel-bar" style={{ width: '55%' }} />
                    <div className="skel skel-bar" style={{ width: '80%' }} />
                    <div className="skel skel-bar" style={{ width: '40%' }} />
                  </div>
                  <div className="skel skel-elo" />
                </div>
              ))}
            </div>
          ) : !hasData ? (
            <div style={{ textAlign: 'center', padding: '32px 16px', color: '#B9D8BC' }}>
              <p>Todavía no hay datos del ranking.</p>
              {errorMsg && (
                <IonText color="danger">
                  <p style={{ fontWeight: 600 }}>Error: {errorMsg}</p>
                </IonText>
              )}
              <p>La primera vez puede tardar: se scrapea página a página con pausas anti-bloqueo.</p>
              <IonButton color="success" onClick={() => void load(false)} disabled={refreshing}>
                Intentar de nuevo
              </IonButton>
            </div>
          ) : visiblePlayers.length === 0 ? (
            <p style={{ textAlign: 'center', color: '#B9D8BC', padding: '24px' }}>
              Sin resultados para esos filtros.
            </p>
          ) : (
            <IonList lines="none" style={{ background: 'transparent' }}>
              {visiblePlayers.map((player, index) => (
                <PlayerRow
                  key={`${player.profileUrl}-${index}`}
                  player={player}
                  rank={index + 1}
                  elo={displayElo(player)}
                  onOpen={setSelectedPlayer}
                />
              ))}
            </IonList>
            )) : teamsList.length === 0 ? (
            <p style={{ textAlign: 'center', color: '#B9D8BC', padding: '24px' }}>
              Sin equipos cargados. Importá el historial o sincronizá partidos.
            </p>
          ) : (
            <IonList lines="none" style={{ background: 'transparent' }}>
              {teamsList
                .slice()
                .sort((a, b) => b.elo - a.elo)
                .map((t, index) => (
                  <IonItem key={t.id} lines="none">
                    <span className="rank-tag">#{index + 1}</span>
                    <IonLabel>
                      <h2>{t.nombre}</h2>
                      <p>
                        ELO {Math.round(t.elo)} · V{t.victorias} E{t.empates} D{t.derrotas}
                      </p>
                    </IonLabel>
                  </IonItem>
                ))}
            </IonList>
          )}
        </div>

        <IonAlert
          isOpen={confirmForceOpen}
          header="Forzar actualización"
          message="Los datos tienen menos de 24 horas. Esto vuelve a consultar Transfermarkt ahora (con pausas de seguridad). ¿Continuar?"
          buttons={[
            { text: 'Cancelar', role: 'cancel' },
            {
              text: 'Actualizar igual',
              handler: () => {
                void load(true);
              },
            },
          ]}
          onDidDismiss={() => setConfirmForceOpen(false)}
        />

        <PlayerDetail
          player={selectedPlayer}
          elo={selectedPlayer ? displayElo(selectedPlayer) : 1500}
          isOpen={selectedPlayer !== null}
          onClose={() => setSelectedPlayer(null)}
        />
      </IonContent>
    </IonPage>
  );
};

export default Home;
