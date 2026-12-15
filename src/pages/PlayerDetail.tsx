import React, { useEffect, useState } from 'react';
import {
  IonBadge,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonText,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import { closeOutline, personCircleOutline } from 'ionicons/icons';

import {
  BONUS_EVENTOS,
  getCurvaEloJugador,
  getTeamEloHistory,
  type CurvaEloJugador,
  type PartidoDeJugador,
  type TeamEloPoint,
} from '../services/elo.service';
import { anioNacimientoDesdeEdad } from '../services/eloJugadorCurva';
import {
  fetchPlayerRecentEvents,
  getPlayerStats,
  type PlayerRecentEventsSummary,
} from '../services/ranking.service';
import type { MatchEvent, Player, PlayerStat } from '../types/transfermarkt';

import './PlayerDetail.css';
import './Home.css';

interface PlayerDetailProps {
  player: Player | null;
  /** ELO a mostrar en la cabecera (el mismo de la tarjeta). */
  elo: number;
  /** URL de bandera de la primera nacionalidad (opcional). */
  flagUrl?: string | null;
  isOpen: boolean;
  onClose: () => void;
  /** Partidos jugados cargados (nivel siguiente del Esqueleto Jugadores). */
  partidos?: PartidoDeJugador[];
  /** Abre el Modal de Partido como nivel siguiente (reemplaza esta ficha). */
  onOpenPartido?: (item: PartidoDeJugador) => void;
}

function formatFechaCorta(iso: string): string {
  const partes = iso.split('-');
  return partes.length === 3 ? `${partes[2]}/${partes[1]}/${partes[0]}` : iso;
}

const EVENT_LABELS: Record<string, string> = {
  yellow_card: 'Amarilla',
  red_card: 'Roja',
  missed_penalty: 'Penal fallado',
  substitution: 'Cambio',
};

/** Delta de bonus de UN evento para este jugador (mismos pesos que el ELO). */
function deltaDeEvento(ev: MatchEvent, playerId: string): number {
  switch (ev.type) {
    case 'yellow_card':
      return BONUS_EVENTOS.yellow_card;
    case 'red_card':
      return BONUS_EVENTOS.red_card;
    case 'missed_penalty':
      return BONUS_EVENTOS.missed_penalty;
    case 'substitution':
      if (ev.playerInId === playerId) return BONUS_EVENTOS.substitution_in;
      if (ev.playerOutId === playerId) return BONUS_EVENTOS.substitution_out;
      return 0;
    default:
      return 0;
  }
}

/** Gráfica SVG simple (sin librerías): trayectoria del ELO del equipo. */
const EloGraph: React.FC<{ points: TeamEloPoint[]; current: number }> = ({
  points,
  current,
}) => {
  const data = points.length > 0 ? points : [{ fecha: '', elo: current, matchId: 0 }];
  const W = 320;
  const H = 96;
  const PAD = 12;
  const values = data.map((d) => d.elo);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const span = rawMax - rawMin || 10;
  const min = rawMin - span * 0.15;
  const max = rawMax + span * 0.15;
  const coords = data.map((d, i) => {
    const x = data.length === 1 ? W / 2 : PAD + (i * (W - 2 * PAD)) / (data.length - 1);
    const y = H - PAD - ((d.elo - min) / (max - min)) * (H - 2 * PAD);
    return { x, y, ...d };
  });
  const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label="Evolución del ELO">
      {coords.length > 1 && (
        <polyline points={polyline} fill="none" stroke="#81C784" strokeWidth="2.5" />
      )}
      {coords.map((c, i) => (
        <circle
          key={i}
          cx={c.x}
          cy={c.y}
          r={i === coords.length - 1 ? 4.5 : 3}
          fill={i === coords.length - 1 ? '#FFD54F' : '#81C784'}
        />
      ))}
    </svg>
  );
};

/**
 * Gráfica anual del ELO dinámico del jugador (Peak ELO + curva de edad, §9).
 * El punto del pico va dorado y más grande; si está retirado, los años
 * posteriores al último activo quedan planos (congelados).
 */
const PlayerEloGraph: React.FC<{ curva: CurvaEloJugador }> = ({ curva }) => {
  const data = curva.eloPorAnio;
  const W = 320;
  const H = 110;
  const PAD = 14;
  const values = data.map((d) => d.elo);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const span = rawMax - rawMin || 10;
  const min = rawMin - span * 0.15;
  const max = rawMax + Math.max(span * 0.15, 5);
  const coords = data.map((d, i) => {
    const x = data.length === 1 ? W / 2 : PAD + (i * (W - 2 * PAD)) / (data.length - 1);
    const y = H - PAD - ((d.elo - min) / (max - min)) * (H - 2 * PAD);
    return { x, y, ...d };
  });
  const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      width="100%"
      height={H}
      role="img"
      aria-label={`Curva anual de ELO del jugador. Pico ${Math.round(curva.eloPico)} en ${curva.anioPico}`}
    >
      {coords.length > 1 && (
        <polyline points={polyline} fill="none" stroke="#81C784" strokeWidth="2.5" />
      )}
      {coords.map((c) => {
        const esPico = c.anio === curva.anioPico && c.elo === curva.eloPico;
        return (
          <circle
            key={c.anio}
            cx={c.x}
            cy={c.y}
            r={esPico ? 5.5 : 3}
            fill={esPico ? '#FFD54F' : '#81C784'}
            stroke={esPico ? '#0d1a10' : 'none'}
            strokeWidth={esPico ? 1.5 : 0}
          >
            <title>
              {c.anio}: ELO {Math.round(c.elo)}
              {c.edad != null ? ` (${c.edad} años)` : ''}
              {esPico ? ' — Peak ELO' : ''}
              {c.congelado ? ' — congelado (retirado)' : ''}
            </title>
          </circle>
        );
      })}
    </svg>
  );
};

const Skeletons: React.FC = () => (
  <div aria-busy="true">
    {[0, 1, 2].map((i) => (
      <div key={i} className="skel-card" style={{ margin: '10px 0' }}>
        <div className="skel skel-circle" />
        <div className="skel-lines">
          <div className="skel skel-bar" style={{ width: '55%' }} />
          <div className="skel skel-bar" style={{ width: '80%' }} />
          <div className="skel skel-bar" style={{ width: '40%' }} />
        </div>
      </div>
    ))}
  </div>
);

const PlayerDetail: React.FC<PlayerDetailProps> = ({
  player,
  elo,
  flagUrl,
  isOpen,
  onClose,
  partidos,
  onOpenPartido,
}) => {
  const [stats, setStats] = useState<PlayerStat[] | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [summary, setSummary] = useState<PlayerRecentEventsSummary | null>(null);
  const [eventsError, setEventsError] = useState<string | null>(null);
  const [history, setHistory] = useState<TeamEloPoint[]>([]);
  const [curva, setCurva] = useState<CurvaEloJugador | null>(null);
  const [clubLogoError, setClubLogoError] = useState(false);
  const [photoError, setPhotoError] = useState(false);

  useEffect(() => {
    if (!isOpen || !player) return undefined;
    let cancelled = false;
    setStats(null);
    setStatsError(null);
    setSummary(null);
    setEventsError(null);
    setHistory([]);
    setCurva(null);
    setClubLogoError(false);
    setPhotoError(false);

    // Peak ELO + curva de edad (§9): determinista desde las muestras
    // embebidas. El año de nacimiento solo se deriva si esta apertura trae
    // edad (ranking en vivo); desde alineaciones de selección viene s/d.
    const tmIdLocal = Number(/spieler\/(\d+)/.exec(player.profileUrl)?.[1] ?? NaN);
    const edadLocal = Number.parseInt((player.age ?? '').trim(), 10);
    const anioNacLocal = anioNacimientoDesdeEdad(
      Number.isNaN(edadLocal) ? null : edadLocal,
      new Date().getFullYear(),
    );
    if (!Number.isNaN(tmIdLocal)) {
      setCurva(getCurvaEloJugador(tmIdLocal, anioNacLocal));
    }

    getPlayerStats(player)
      .then((data) => {
        if (!cancelled) setStats(data.stats);
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setStatsError(e instanceof Error ? e.message : 'No se pudieron cargar las estadísticas.');
        }
      });

    fetchPlayerRecentEvents(player, 3)
      .then((s) => {
        if (!cancelled) setSummary(s);
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setEventsError(e instanceof Error ? e.message : 'No se pudo cargar el historial.');
        }
      });

    const clubId = Number(/\/verein\/(\d+)/.exec(player.clubUrl)?.[1] ?? NaN);
    if (!Number.isNaN(clubId)) {
      getTeamEloHistory(clubId)
        .then((points) => {
          if (!cancelled) setHistory(points);
        })
        .catch(() => {
          if (!cancelled) setHistory([]);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [isOpen, player]);

  const playerId = player ? (/spieler\/(\d+)/.exec(player.profileUrl)?.[1] ?? '') : '';
  const nationality = player?.nationality?.trim() || 'Desconocida';
  const showClubLogo = !!player?.clubLogoUrl && !clubLogoError;
  const showPhoto = !!player?.photoUrl && !photoError;

  if (!isOpen) return null;

  return (
    <div
      className="overlay-root open"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="overlay-panel">
      <IonHeader>
        <IonToolbar className="home-toolbar">
          <IonTitle>{player?.name ?? 'Detalle'}</IonTitle>
          <IonButtons slot="end">
            <IonButton onClick={onClose} aria-label="Cerrar">
              <IonIcon icon={closeOutline} />
            </IonButton>
          </IonButtons>
        </IonToolbar>
      </IonHeader>

      <IonContent className="home-content">
        {player && (
          <div className="detail-wrap">
            {/* Cabecera */}
            <div className="detail-header">
              <div className="detail-photo-wrap">
                {showPhoto ? (
                  <img
                    className="detail-photo"
                    src={player.photoUrl}
                    alt={player.name}
                    onError={() => setPhotoError(true)}
                  />
                ) : (
                  <IonIcon
                    icon={personCircleOutline}
                    style={{ width: '96px', height: '96px', fontSize: '72px', color: '#81C784' }}
                  />
                )}
                {showClubLogo && (
                  <img
                    className="detail-shield"
                    src={player.clubLogoUrl}
                    alt=""
                    onError={() => setClubLogoError(true)}
                  />
                )}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <h1 className="detail-name">{player.name}</h1>
                <p className="detail-sub">
                  {player.normalizedPosition} · {player.age ? `${player.age} años` : 'Edad s/d'}
                </p>
                <p className="detail-sub">
                  {player.club}
                  {player.value ? ` · ${player.value}` : ''}
                </p>
                <div style={{ marginTop: '6px' }}>
                  {flagUrl && (
                    <img
                      className="bandera-img"
                      src={flagUrl}
                      alt=""
                      style={{ marginRight: '6px' }}
                    />
                  )}
                  <IonBadge color={nationality === 'Desconocida' ? 'medium' : 'success'}>
                    {nationality}
                  </IonBadge>
                </div>
              </div>
              <div
                className="elo-badge elo-badge-lg"
                title={
                  curva
                    ? 'ELO actual del jugador (dinámico, con curva de edad)'
                    : 'ELO del jugador'
                }
              >
                <span className="elo-value">
                  {curva ? Math.round(curva.eloActual) : Math.round(elo)}
                </span>
                <span className="elo-label">ELO</span>
              </div>
            </div>

            {/* Peak ELO + ELO dinámico con curva de edad (§9) */}
            <div className="detail-section">
              <h3>ELO del jugador — Pico y curva de edad</h3>
              {curva ? (
                <>
                  <div className="elo-pico-grid">
                    <div className="elo-pico-card elo-pico-card-pico">
                      <span className="elo-pico-valor">{Math.round(curva.eloPico)}</span>
                      <span className="elo-pico-label">ELO Pico</span>
                      <span className="elo-pico-sub">
                        {curva.anioPico}
                        {curva.edadPico != null ? ` · ${curva.edadPico} años` : ''}
                        {!curva.retirado ? ' · aún en progreso' : ''}
                      </span>
                    </div>
                    <div className="elo-pico-card elo-pico-card-actual">
                      <span className="elo-pico-valor">{Math.round(curva.eloActual)}</span>
                      <span className="elo-pico-label">ELO Actual</span>
                      <span className="elo-pico-sub">
                        {curva.retirado
                          ? `congelado al cierre de ${curva.anioCongelado}`
                          : `${curva.eloPorAnio[0].anio} → ${curva.eloPorAnio[curva.eloPorAnio.length - 1].anio}`}
                      </span>
                    </div>
                  </div>
                  <PlayerEloGraph curva={curva} />
                  <div className="detail-caption">
                    {curva.retirado
                      ? `Retirado — ELO congelado al cierre de ${curva.anioCongelado}. El Peak ELO (${Math.round(curva.eloPico)} en ${curva.anioPico}${curva.edadPico != null ? `, a los ${curva.edadPico} años` : ''}) queda como su mejor marca.`
                      : `Curva anual con decaimiento por edad e inactividad (§9). El punto dorado es el Peak ELO.`}
                    {curva.edadPico == null
                      ? ' Sin año de nacimiento cargado: no se muestra la edad del pico ni se aplica decaimiento por edad.'
                      : ''}
                  </div>
                </>
              ) : (
                <p className="detail-caption" style={{ margin: 0 }}>
                  Sin datos suficientes para Peak ELO y curva de edad (se calcula para jugadores
                  de selección con alineaciones cargadas —ARG/URU— y al menos 2 años con partidos).
                </p>
              )}
            </div>

            {/* Evolución del ELO del equipo */}
            <div className="detail-section">
              <h3>Evolución del ELO del equipo</h3>
              <EloGraph points={history} current={elo} />
              <div className="detail-caption">
                {history.length > 0
                  ? `${history.length} partidos procesados · ${history[0].fecha} → ${history[history.length - 1].fecha}`
                  : 'Sin historial procesado todavía: sincronizá desde la pantalla principal.'}
              </div>
            </div>

            {/* Rendimiento agregado */}
            <div className="detail-section">
              <h3>Rendimiento</h3>
              {statsError ? (
                <IonText color="danger">
                  <p style={{ margin: 0, fontSize: '13px', fontWeight: 600 }}>Error: {statsError}</p>
                </IonText>
              ) : stats === null ? (
                <Skeletons />
              ) : stats.length === 0 ? (
                <p className="detail-caption" style={{ margin: 0 }}>
                  Sin estadísticas de rendimiento disponibles.
                </p>
              ) : (
                <>
                  <div className="stat-row stat-head">
                    <span>Competición</span>
                    <span>Partidos</span>
                    <span>Goles</span>
                    <span>Asist.</span>
                    <span>Minutos</span>
                  </div>
                  {stats.map((s, i) => (
                    <div className="stat-row" key={`${s.competition}-${i}`}>
                      <span>{s.competition}</span>
                      <span>{s.matches}</span>
                      <span>{s.goals}</span>
                      <span>{s.assists}</span>
                      <span>{s.minutes}</span>
                    </div>
                  ))}
                </>
              )}
            </div>

            {/* Partidos jugados (Esqueleto Jugadores, nivel 2) */}
            {partidos && partidos.length > 0 && onOpenPartido && (
              <div className="detail-section">
                <h3>Partidos jugados</h3>
                {partidos.map((item, i) => (
                  <div
                    key={`${item.partido.fecha}-${item.partido.rival}-${i}`}
                    className="partido-row"
                    role="button"
                    tabIndex={0}
                    style={{ cursor: 'pointer' }}
                    onClick={() => onOpenPartido(item)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') onOpenPartido(item);
                    }}
                  >
                    <div className="partido-fecha">{formatFechaCorta(item.partido.fecha)}</div>
                    <div className="partido-main">
                      <div className="partido-line1">
                        <b>{item.seleccionNombre}</b>{' '}
                        <span className="partido-score">
                          {item.partido.gf}-{item.partido.gc}
                        </span>{' '}
                        vs <b>{item.partido.rival}</b>
                      </div>
                      <div className="partido-torneo">
                        {item.partido.torneo}
                        {item.partido.etapa ? ` · ${item.partido.etapa}` : ''}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Últimos partidos: eventos del jugador */}
            <div className="detail-section">
              <h3>Últimos partidos</h3>
              {eventsError ? (
                <IonText color="danger">
                  <p style={{ margin: 0, fontSize: '13px', fontWeight: 600 }}>Error: {eventsError}</p>
                </IonText>
              ) : summary === null ? (
                <Skeletons />
              ) : summary.events.length === 0 ? (
                <p className="detail-caption" style={{ margin: 0 }}>
                  Sin eventos (tarjetas, penales fallados o cambios) en los últimos{' '}
                  {summary.matchesChecked.length} partidos.
                </p>
              ) : (
                <>
                  {summary.events.map((ev, i) => {
                    const delta = deltaDeEvento(ev, playerId);
                    return (
                      <div className="event-row" key={`${ev.matchUrl ?? ''}-${ev.type}-${ev.minute}-${i}`}>
                        <span className="event-minute">{ev.minute || 's/d'}</span>
                        <span className="event-main">
                          {EVENT_LABELS[ev.type] ?? ev.type}
                          <span className="event-detail"> · {ev.detail}</span>
                        </span>
                        <span
                          className={`event-delta ${delta < 0 ? 'negative' : 'positive'}`}
                        >
                          {delta > 0 ? `+${delta}` : delta}
                        </span>
                      </div>
                    );
                  })}
                  <div className="detail-caption">
                    Bonus total en la ventana: {summary.bonus >= 0 ? '+' : ''}
                    {summary.bonus} · ELO equipo {Math.round(summary.teamElo)}
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </IonContent>
      </div>
    </div>
  );
};

export default PlayerDetail;
