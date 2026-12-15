import {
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
  IonSpinner,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import {
  arrowBackOutline,
  closeOutline,
  football,
  personCircleOutline,
  personOutline,
  refreshOutline,
  shieldOutline,
  swapHorizontal,
  trophyOutline,
} from 'ionicons/icons';
import { App as CapacitorApp } from '@capacitor/app';
import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';

import {
  ANIO_JUGADORES_SELECCIONES,
  corteSeleccion,
  escudoHistoricoRival,
  escudoPorClubId,
  fotoJugador,
  getAlineacionesPorSeleccion,
  getClubDetalleCorte,
  getClubesCorte,
  getHistoricoEquipos,
  getJugadoresAgrupadosCorte,
  getJugadorPorId,
  getPartidosDeJugador,
  getPartidosDeJugadorBaseDatos,
  getSelecciones,
  getSeleccionesCorte,
  importarJugadoresSeleccion,
  importarJugadoresUnificado,
  importarSelecciones,
  urlBanderaSeleccion,
  type AlineacionPartido,
  type ClubResumen,
  type EloAnio,
  type JugadorGlobal,
  type JugadorPartido,
  type LogroSeleccion,
  type PartidoDeJugador,
  type PartidoSeleccion,
  type SeleccionCorte,
  type SeleccionSummary,
  type TeamSummary,
} from '../services/elo.service';
import { AnioSelector, useAnioTab } from '../components/AnioSelector';
import PlayerDetail from './PlayerDetail';
import type { Player } from '../types/transfermarkt';

import './Home.css';

export type HomeSection = 'selecciones' | 'clubes' | 'jugadores';

/**
 * Placeholder sin escudo: nunca iniciales en círculo como emblema.
 * Escudo genérico (silueta de escudo) atenuado; el nombre va al lado.
 */
const SinEscudo: React.FC<{ grande?: boolean; label?: string }> = ({ grande, label }) => (
  <div
    className={`escudo-sin-box${grande ? ' escudo-sin-box-grande' : ''}`}
    role="img"
    aria-label={label ?? 'Sin escudo'}
    title={label ?? 'Sin escudo'}
  >
    <IonIcon icon={shieldOutline} aria-hidden="true" />
  </div>
);

function eloClass(elo: number): string {
  return elo > 0 ? 'positive' : elo < 0 ? 'negative' : 'neutral';
}

/** Variante grande de un escudo TM (small → big); si no aplica, queda igual. */
function escudoBig(url: string): string {
  return url.replace('/wappen/small/', '/wappen/big/');
}

/** Variante chica de un escudo TM (big → small); si no aplica, queda igual. */
function escudoSmall(url: string): string {
  return url.replace('/wappen/big/', '/wappen/small/');
}

function formatEdad(edad: number): string {
  return `${String(edad).replace('.', ',')} años`;
}

function formatDelta(delta: number): string {
  const txt = String(Math.abs(delta).toFixed(1)).replace('.', ',');
  return delta > 0 ? `+${txt}` : delta < 0 ? `−${txt}` : txt;
}

function formatFecha(iso: string): string {
  const partes = iso.split('-');
  return partes.length === 3 ? `${partes[2]}/${partes[1]}/${partes[0]}` : iso;
}

// --------------------------------------------------------------------
// Filas
// --------------------------------------------------------------------

/** Fila del ranking de Jugadores: ELO individual, agrupada por posición. */
const JugadorGlobalRow: React.FC<{
  jugador: JugadorGlobal;
  escudoUrl?: string | null;
  banderaUrl?: string | null;
  onOpen: (jugador: JugadorGlobal) => void;
}> = ({ jugador: j, escudoUrl, banderaUrl, onOpen }) => {
  const [shieldError, setShieldError] = useState(false);
  const [photoError, setPhotoError] = useState(false);

  useEffect(() => {
    setShieldError(false);
    setPhotoError(false);
  }, [escudoUrl, j.tmId, j.foto]);

  const fotoUrl = j.foto ?? fotoJugador(j.tmId);

  return (
    <IonItem
      className="player-card"
      lines="none"
      button
      detail={false}
      onClick={() => onOpen(j)}
    >
      <div slot="start" className="photo-wrap">
        {fotoUrl && !photoError ? (
          <>
            <img
              className="player-photo"
              src={fotoUrl}
              alt=""
              loading="lazy"
              onError={() => setPhotoError(true)}
            />
            {escudoUrl && !shieldError && (
              <img
                className="club-shield-badge"
                src={escudoUrl}
                alt=""
                loading="lazy"
                onError={() => setShieldError(true)}
              />
            )}
          </>
        ) : (
          <IonIcon
            icon={personCircleOutline}
            className="jugador-siluetasvg"
            aria-label="Sin foto"
          />
        )}
      </div>

      <IonLabel>
        <h2 style={{ color: '#F5FBF5', fontWeight: 700, fontSize: '17px' }}>
          {banderaUrl && <img className="bandera-img" src={banderaUrl} alt="" loading="lazy" />}
          {j.nombre}
        </h2>
        <p style={{ color: '#B9D8BC' }}>
          {j.posicion}
          {j.seleccionNombre ? ` · ${j.seleccionNombre}` : ''}
        </p>
        <p style={{ color: '#8FAE94', fontSize: '12px' }}>
          {j.partidos} PJ{j.goles > 0 ? ` · ${j.goles} gol${j.goles === 1 ? '' : 'es'}` : ''}
        </p>
      </IonLabel>

      <div slot="end">
        <div
          className={`elo-badge ${eloClass(j.eloGlobal)}`}
          title="ELO global individual por posición"
        >
          <span className="elo-value">{Math.round(j.eloGlobal)}</span>
          <span className="elo-label">ELO</span>
        </div>
      </div>
    </IonItem>
  );
};

/** Fila de un club en el ranking de Clubes (ELO propio, separado del de selecciones). */
const ClubRow: React.FC<{ club: ClubResumen; rank: number; onOpen: (club: ClubResumen) => void }> = ({
  club,
  rank,
  onOpen,
}) => {
  const [imgError, setImgError] = useState(false);
  const [bigFailed, setBigFailed] = useState(false);

  useEffect(() => {
    setImgError(false);
    setBigFailed(false);
  }, [club.escudo]);

  const shieldSrc = bigFailed ? club.escudo : escudoBig(club.escudo);

  return (
    <IonItem className="player-card team-card" lines="none" button detail={false} onClick={() => onOpen(club)}>
      <span className="rank-tag">#{rank}</span>
      <div slot="start" className="team-shield-wrap">
        {club.escudo && !imgError ? (
          <img
            className="team-shield"
            src={shieldSrc}
            alt=""
            loading="lazy"
            onError={() => {
              if (!bigFailed && shieldSrc !== club.escudo) setBigFailed(true);
              else setImgError(true);
            }}
          />
        ) : (
          <SinEscudo label={`Sin escudo de ${club.nombre}`} />
        )}
      </div>

      <IonLabel>
        <h2 style={{ color: '#F5FBF5', fontWeight: 700, fontSize: '17px' }}>{club.nombre}</h2>
        <p style={{ color: '#B9D8BC' }}>
          V{club.victorias} E{club.empates} D{club.derrotas}
          {club.pj > 0 ? ` · ${club.pj} PJ` : ''}
        </p>
      </IonLabel>

      <div slot="end">
        <div className={`elo-badge ${eloClass(club.elo)}`} title="ELO del club">
          <span className="elo-value">{Math.round(club.elo)}</span>
          <span className="elo-label">ELO</span>
        </div>
      </div>
    </IonItem>
  );
};

/**
 * Escudo de una selección con fallback a iniciales si la imagen falla
 * (sin URL, sin red o CDN caído la lista no se rompe).
 */
const SeleccionEscudo: React.FC<{
  seleccion: SeleccionSummary;
  className?: string;
}> = ({ seleccion, className }) => {
  const [srcIndex, setSrcIndex] = useState(0);

  useEffect(() => {
    setSrcIndex(0);
  }, [seleccion.escudo]);

  // Siempre la variante big primero (nítida); si falla, la small.
  const sources = [...new Set([escudoBig(seleccion.escudo), escudoSmall(seleccion.escudo)])];

  if (seleccion.escudo && srcIndex < sources.length) {
    return (
      <img
        className={className ?? 'team-shield'}
        src={sources[srcIndex]}
        alt={`Escudo de ${seleccion.nombre}`}
        loading="lazy"
        onError={() => setSrcIndex((i) => i + 1)}
      />
    );
  }
  return (
    <SinEscudo
      grande={className === 'seleccion-detalle-escudo'}
      label={`Sin escudo de ${seleccion.nombre}`}
    />
  );
};

const SeleccionRow: React.FC<{
  seleccion: SeleccionSummary;
  /** Corte del año seleccionado (ELO coherente o en recálculo). */
  corte?: SeleccionCorte;
  onOpen: (seleccion: SeleccionSummary) => void;
}> = ({ seleccion, corte, onOpen }) => {
  const eloMostrar = corte ? corte.elo : seleccion.elo;
  const enRecalculo = corte?.enRecalculo ?? false;
  return (
    <IonItem
      className="player-card team-card"
      lines="none"
      button
      detail={false}
      onClick={() => onOpen(seleccion)}
    >
      <div slot="start" className="seleccion-shield-wrap">
        <SeleccionEscudo seleccion={seleccion} className="seleccion-shield-list" />
      </div>

      <IonLabel>
        <h2 style={{ color: '#F5FBF5', fontWeight: 700, fontSize: '17px' }}>{seleccion.nombre}</h2>
        <p style={{ color: '#B9D8BC' }}>
          {seleccion.confederacion || 'Confederación s/d'}
          {seleccion.rankingFifa != null ? ` · Ranking FIFA #${seleccion.rankingFifa}` : ''}
          {enRecalculo ? ' · ELO en recálculo' : ''}
        </p>
      </IonLabel>

      <div slot="end">
        <div
          className={`elo-text ${eloClass(eloMostrar)}`}
          title={enRecalculo ? 'ELO histórico en recálculo' : 'ELO de la selección en el año seleccionado'}
        >
          {Math.round(eloMostrar)}
          <span className="elo-text-label">ELO</span>
        </div>
      </div>
    </IonItem>
  );
};

/** Tarjeta compacta de un título ganado (trofeo, torneo, cantidad y años). */
const LogroCard: React.FC<{ logro: LogroSeleccion }> = ({ logro }) => {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [logro.imagen]);

  return (
    <div className="logro-card">
      {logro.imagen && !imgError ? (
        <img
          className="logro-img"
          src={logro.imagen}
          alt=""
          loading="lazy"
          onError={() => setImgError(true)}
        />
      ) : (
        <IonIcon icon={trophyOutline} className="logro-icon-fallback" aria-hidden="true" />
      )}
      <div className="logro-torneo">{logro.torneo}</div>
      <div className="logro-cant">×{logro.cantidad}</div>
      {logro.anios.length > 0 && <div className="logro-anios">{logro.anios.join(', ')}</div>}
    </div>
  );
};

/** Marcadores de evento de un jugador en la alineación (goles/tarjetas). */
const EventMarkers: React.FC<{ j: JugadorPartido }> = ({ j }) => (
  <>
    {j.goles > 0 && (
      <span className="ev-gol" title={`${j.goles} gol(es)`}>
        <IonIcon icon={football} />{j.goles > 1 ? `×${j.goles}` : ''}
      </span>
    )}
    {j.amarillas > 0 && <span className="ev-amarilla" title="Amarilla">■</span>}
    {j.rojas > 0 && <span className="ev-roja" title="Roja">■</span>}
  </>
);

/** Foto mínima de jugador: si no carga/no hay, no se muestra nada. */
const JugadorFotoMini: React.FC<{ foto?: string | null }> = ({ foto }) => {
  const [err, setErr] = useState(false);
  useEffect(() => {
    setErr(false);
  }, [foto]);
  if (!foto || err) return null;
  return (
    <img
      className="jugador-foto-mini"
      src={foto}
      alt=""
      loading="lazy"
      onError={() => setErr(true)}
    />
  );
};

const AlineacionGrupo: React.FC<{
  titulo: string;
  jugadores: JugadorPartido[];
  flagUrl?: string | null;
  onPlayerTap?: (j: JugadorPartido) => void;
}> = ({ titulo, jugadores, flagUrl, onPlayerTap }) => {
  const titulares = jugadores.filter((j) => j.rol === 'titular');
  const suplentes = jugadores.filter((j) => j.rol === 'suplente');
  if (titulares.length === 0 && suplentes.length === 0) return null;
  return (
    <>
      <div className="alineacion-titulo">{titulo} — Titulares</div>
      {titulares.map((j, i) => (
        <div
          key={`${j.tmId ?? j.nombre}-${i}`}
          className="alineacion-line"
          role={onPlayerTap ? 'button' : undefined}
          tabIndex={onPlayerTap ? 0 : undefined}
          style={onPlayerTap ? { cursor: 'pointer' } : undefined}
          onClick={onPlayerTap ? () => onPlayerTap(j) : undefined}
          onKeyDown={
            onPlayerTap
              ? (e) => {
                  if (e.key === 'Enter' || e.key === ' ') onPlayerTap(j);
                }
              : undefined
          }
        >
          <JugadorFotoMini foto={j.foto} />
          {flagUrl && <img className="bandera-img" src={flagUrl} alt="" loading="lazy" />}
          <b>{j.nombre}</b>
          {j.posicion ? <span className="alineacion-pos"> ({j.posicion})</span> : null}
          <EventMarkers j={j} />
        </div>
      ))}
      {suplentes.length > 0 && (
        <div className="alineacion-suplentes">
          <span className="alineacion-titulo-inline">Suplentes: </span>
          {suplentes.map((j, i) => (
            <span
              key={`${j.tmId ?? j.nombre}-${i}`}
              role={onPlayerTap ? 'button' : undefined}
              tabIndex={onPlayerTap ? 0 : undefined}
              style={onPlayerTap ? { cursor: 'pointer' } : undefined}
              onClick={onPlayerTap ? () => onPlayerTap(j) : undefined}
            >
              {j.nombre}
              <EventMarkers j={j} />
              {i < suplentes.length - 1 ? ', ' : ''}
            </span>
          ))}
        </div>
      )}
    </>
  );
};

/** Pantalla dedicada de un partido: cabecera, cronología, alineaciones y stats.
 * Exportada: la reutiliza `MatchScreen` (Mundo/Continente/Datos). */
export const MatchDetailModal: React.FC<{
  partido: PartidoSeleccion | null;
  alineacion: AlineacionPartido | null;
  seleccionNombre: string;
  escudoPropiaUrl: string | null;
  escudoRivalUrl: string | null;
  banderaPropiaUrl: string | null;
  banderaRivalUrl: string | null;
  onClose: () => void;
  onPlayerTap: (j: JugadorPartido, lado: 'propia' | 'rival') => void;
}> = ({
  partido: p,
  alineacion,
  seleccionNombre,
  escudoPropiaUrl,
  escudoRivalUrl,
  banderaPropiaUrl,
  banderaRivalUrl,
  onClose,
  onPlayerTap,
}) => {
  const deltaClass =
    p && p.deltaElo > 0 ? 'positive' : p && p.deltaElo < 0 ? 'negative' : 'neutral';
  const eventos = alineacion?.eventos ?? [];
  const estadisticas = alineacion?.estadisticas ?? null;

  if (!p) return null;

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
          <IonTitle>Partido</IonTitle>
          <IonButtons slot="end">
            <IonButton onClick={onClose} aria-label="Cerrar">
              <IonIcon slot="icon-only" icon={closeOutline} />
            </IonButton>
          </IonButtons>
        </IonToolbar>
      </IonHeader>
      <IonContent className="home-content">
        {p && (
          <div style={{ padding: '16px' }}>
            <div className="player-card partido-detalle-head">
              <div className="pd-team">
                {escudoPropiaUrl && <img className="pd-escudo" src={escudoPropiaUrl} alt="" />}
                <span>
                  {banderaPropiaUrl && (
                    <img className="bandera-img" src={banderaPropiaUrl} alt="" />
                  )}
                  {seleccionNombre}
                </span>
              </div>
              <div className="pd-score">
                {p.gf} - {p.gc}
              </div>
              <div className="pd-team">
                {escudoRivalUrl && <img className="pd-escudo" src={escudoRivalUrl} alt="" />}
                <span>
                  {banderaRivalUrl && (
                    <img className="bandera-img" src={banderaRivalUrl} alt="" />
                  )}
                  {p.rival}
                </span>
              </div>
            </div>
            <p className="pd-meta">
              {formatFecha(p.fecha)} · {p.torneo}
              {p.etapa ? ` · ${p.etapa}` : ''}
              {p.oficial === false ? ' · No oficial (W atenuado)' : ''}
              {' · '}
              <span className={`partido-delta ${deltaClass}`}>
                ΔELO {formatDelta(p.deltaElo)}
              </span>
            </p>

            <h3 className="detalle-section-title">Cronología</h3>
            {eventos.length > 0 ? (
              <div className="player-card" style={{ padding: '8px 14px' }}>
                {eventos.map((e, i) => (
                  <div key={i} className="pd-ev-row">
                    {e.tipo === 'gol' || e.tipo === 'penaltis' ? (
                      <IonIcon icon={football} className="ev-gol" />
                    ) : e.tipo === 'cambio' ? (
                      <IonIcon icon={swapHorizontal} className="pd-ev-cambio" />
                    ) : (
                      <span
                        className={
                          /roja/i.test(e.descripcion) ? 'ev-roja' : 'ev-amarilla'
                        }
                      >
                        ■
                      </span>
                    )}
                    <span className="pd-ev-desc">
                      <b>{e.jugador}</b>
                      {e.descripcion
                        ? ` — ${e.descripcion.startsWith(e.jugador) ? e.descripcion.slice(e.jugador.length).replace(/^[ ,]+/, '') : e.descripcion}`
                        : ''}
                    </span>
                    {e.marcador && <span className="pd-ev-marcador">{e.marcador}</span>}
                  </div>
                ))}
              </div>
            ) : (
              <p className="sin-datos">
                {p.gf === 0 && p.gc === 0
                  ? 'Sin eventos registrados en el partido'
                  : 'Sin cronología detallada todavía.'}
              </p>
            )}

            <h3 className="detalle-section-title">Alineaciones</h3>
            {alineacion && (alineacion.propia.length > 0 || alineacion.rival.length > 0) ? (
              <div className="player-card" style={{ padding: '12px 16px' }}>
                <AlineacionGrupo
                  titulo={seleccionNombre}
                  jugadores={alineacion.propia}
                  flagUrl={banderaPropiaUrl}
                  onPlayerTap={(j) => onPlayerTap(j, 'propia')}
                />
                <AlineacionGrupo
                  titulo={p.rival}
                  jugadores={alineacion.rival}
                  flagUrl={banderaRivalUrl}
                  onPlayerTap={(j) => onPlayerTap(j, 'rival')}
                />
              </div>
            ) : (
              <p className="sin-datos">Sin datos de jugadores para este partido.</p>
            )}

            <h3 className="detalle-section-title">Estadísticas</h3>
            {estadisticas && Object.keys(estadisticas).length > 0 ? (
              <div className="plantilla-grid">
                {Object.entries(estadisticas).map(([clave, v]) => (
                  <div key={clave} className="stat-cell">
                    <div className="stat-label">{clave}</div>
                    <div className="stat-value">
                      {v.local} - {v.visitante}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="sin-datos">Sin estadísticas disponibles.</p>
            )}
          </div>
        )}
      </IonContent>
      </div>
    </div>
  );
};

/** Fila de un partido histórico con su ΔELO (variación que aplicó). */
const PartidoRow: React.FC<{
  partido: PartidoSeleccion;
  escudoUrl?: string | null;
  alineacion?: AlineacionPartido | null;
  onOpenPartido?: (p: PartidoSeleccion) => void;
}> = ({ partido: p, escudoUrl, alineacion, onOpenPartido }) => {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [escudoUrl, p.fecha, p.rival]);

  const resClass = p.resultado === 'V' ? 'positive' : p.resultado === 'E' ? 'neutral' : 'negative';
  const deltaClass = p.deltaElo > 0 ? 'positive' : p.deltaElo < 0 ? 'negative' : 'neutral';
  const condTxt = p.condicion === 'H' ? 'Local' : p.condicion === 'A' ? 'Visitante' : 'Neutral';

  const hayAlineacion = !!alineacion && (alineacion.propia.length > 0 || alineacion.rival.length > 0);

  const abrir = () => onOpenPartido?.(p);

  return (
    <div
      className="partido-row"
      role="button"
      tabIndex={0}
      style={{ cursor: 'pointer' }}
      onClick={abrir}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') abrir();
      }}
    >
      <div className="partido-escudo-wrap">
        {escudoUrl && !imgError && (
          <img
            className="partido-escudo"
            src={escudoUrl}
            alt=""
            loading="lazy"
            onError={() => setImgError(true)}
          />
        )}
      </div>
      <div className="partido-fecha">{formatFecha(p.fecha)}</div>
      <div className="partido-main">
        <div className="partido-line1">
          <span className={`partido-res ${resClass}`}>{p.resultado}</span>
          <b>{p.rival}</b>{' '}
          <span className="partido-cond">({condTxt})</span>{' '}
          <span className="partido-score">
            {p.gf}-{p.gc}
            {p.detalle ? ` ${p.detalle}` : ''}
          </span>
        </div>
        <div className="partido-torneo">
          {p.torneo}
          {p.etapa ? ` · ${p.etapa}` : ' · —'}
          {p.oficial === false ? ' · No oficial (W atenuado)' : ''}
        </div>
      </div>
      <div className={`partido-delta ${deltaClass}`} title="Variación de ELO de este partido">
        {formatDelta(p.deltaElo)}
        <span className="partido-delta-label">ELO</span>
      </div>
      {hayAlineacion && <span style={{ color: '#8FAE94' }}>▸</span>}
    </div>
  );
};

/** Gráfica simple de evolución del ELO por año (SVG sin dependencias). */
const EloChart: React.FC<{ data: EloAnio[] }> = ({ data }) => {
  if (data.length === 0) return null;
  const W = 320;
  const H = 110;
  const PAD = 10;
  const elos = data.map((d) => d.elo);
  const minE = Math.min(...elos);
  const maxE = Math.max(...elos);
  const span = maxE - minE || 1;
  const lo = minE - span * 0.15;
  const hi = maxE + span * 0.15;
  const x = (i: number) =>
    data.length === 1 ? W / 2 : PAD + (i * (W - 2 * PAD)) / (data.length - 1);
  const y = (e: number) => H - PAD - ((e - lo) / (hi - lo)) * (H - 2 * PAD);
  const pts = data.map((d, i) => `${x(i).toFixed(1)},${y(d.elo).toFixed(1)}`).join(' ');
  const area = `${PAD},${H - PAD} ${pts} ${x(data.length - 1).toFixed(1)},${H - PAD}`;
  const zeroY = 0 >= lo && 0 <= hi ? y(0) : null;
  const first = data[0];
  const last = data[data.length - 1];

  return (
    <svg className="elo-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Evolución del ELO por año">
      {zeroY != null && (
        <line x1={PAD} x2={W - PAD} y1={zeroY} y2={zeroY} stroke="rgba(200,230,201,.35)" strokeDasharray="3 3" />
      )}
      <polygon points={area} fill="rgba(129,199,132,.15)" />
      <polyline points={pts} fill="none" stroke="#81C784" strokeWidth="2" strokeLinejoin="round" />
      <circle cx={x(data.length - 1)} cy={y(last.elo)} r="3" fill="#A5D6A7" />
      <text x={PAD} y={PAD + 2} fill="#8FAE94" fontSize="9">{maxE}</text>
      <text x={W - PAD} y={PAD + 2} fill="#8FAE94" fontSize="9" textAnchor="end">{first.anio}</text>
      <text x={PAD} y={H - 2} fill="#8FAE94" fontSize="9">{minE}</text>
      <text x={W - PAD} y={H - 2} fill="#8FAE94" fontSize="9" textAnchor="end">{last.anio}</text>
    </svg>
  );
};

// --------------------------------------------------------------------
// Navegación por niveles (una pestaña = una sección fija, sin filtros)
// --------------------------------------------------------------------

interface JugadorAbierto {
  player: Player;
  elo: number;
  flagUrl: string | null;
  partidos: PartidoDeJugador[];
}

type PartidoCtx = {
  partido: PartidoSeleccion;
  alineacion: AlineacionPartido | null;
  propiaNombre: string;
  propiaId: number | null;
  escudoPropiaUrl: string | null;
  escudoRivalUrl: string | null;
  banderaPropiaUrl: string | null;
  banderaRivalUrl: string | null;
};

type NavLevel =
  | { kind: 'root' }
  | { kind: 'seleccion'; seleccion: SeleccionSummary }
  | { kind: 'seleccion-partidos'; seleccion: SeleccionSummary }
  | { kind: 'club'; clubId: number }
  | { kind: 'club-partidos'; clubId: number }
  | { kind: 'club-plantilla'; clubId: number }
  | { kind: 'jugador'; jugador: JugadorAbierto }
  | ({ kind: 'partido' } & PartidoCtx);

const TITULO_ROOT: Record<HomeSection, string> = {
  selecciones: 'Selecciones',
  clubes: 'Clubes',
  jugadores: 'Jugadores',
};

const RUTA_SECTION: Record<HomeSection, string> = {
  selecciones: '/selecciones',
  clubes: '/clubes',
  jugadores: '/jugadores',
};

/**
 * Partidos de una selección en el año del corte: solo desde bases coherentes
 * con ese año (multilateral en sus años; serie individual en 2025). En
 * recálculo no se muestran partidos de la base vieja.
 */
function partidosDeAnioCorte(
  seleccion: SeleccionSummary,
  anio: number,
  corte: SeleccionCorte,
): PartidoSeleccion[] {
  if (corte.enRecalculo || !seleccion.partidos?.length) return [];
  return seleccion.partidos
    .filter((p) => Number(p.fecha.slice(0, 4)) === anio)
    .reverse();
}

const Home: React.FC<{ section: HomeSection }> = ({ section }) => {
  const location = useLocation();
  const [navStack, setNavStack] = useState<NavLevel[]>([{ kind: 'root' }]);
  const top = navStack[navStack.length - 1];

  // Corte temporal `< año >` por pestaña (persistido): cambiar de año
  // recalcula toda la vista y vuelve a la raíz del stack.
  const [anio, anios, setAnioTab] = useAnioTab(section, ANIO_JUGADORES_SELECCIONES);
  const cambiarAnio = (next: number) => {
    setAnioTab(next);
    setNavStack([{ kind: 'root' }]);
  };

  const [selecciones, setSelecciones] = useState<SeleccionSummary[]>([]);
  const [seleccionesLoading, setSeleccionesLoading] = useState(section !== 'clubes');
  const [alineacionesMap, setAlineacionesMap] = useState<Record<string, AlineacionPartido>>({});
  const [gruposJugadores, setGruposJugadores] = useState<
    { titulo: string; jugadores: JugadorGlobal[] }[]
  >([]);
  const [jugadoresLoading, setJugadoresLoading] = useState(section === 'jugadores');
  const [partidosVisible, setPartidosVisible] = useState(15);
  const [equipos2025, setEquipos2025] = useState<TeamSummary[]>([]);
  const [equipos2025Loading, setEquipos2025Loading] = useState(section === 'clubes');

  const cortes = useMemo(
    () => (section === 'selecciones' ? getSeleccionesCorte(selecciones, anio) : []),
    [section, selecciones, anio],
  );

  const clubesCorte = useMemo<ClubResumen[]>(() => {
    if (section !== 'clubes') return [];
    if (anio === ANIO_JUGADORES_SELECCIONES) {
      return equipos2025.map((t) => ({
        clubId: t.id,
        nombre: t.nombre,
        elo: t.elo,
        victorias: t.victorias,
        empates: t.empates,
        derrotas: t.derrotas,
        pj: t.played,
        gf: 0,
        gc: 0,
        escudo: t.escudo,
        primerAnio: ANIO_JUGADORES_SELECCIONES,
        ultimoAnio: ANIO_JUGADORES_SELECCIONES,
      }));
    }
    return getClubesCorte(anio);
  }, [section, anio, equipos2025]);

  const push = (level: NavLevel) => {
    setPartidosVisible(15);
    setNavStack((prev) => [...prev, level]);
  };
  const pop = () => setNavStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));

  // Botón atrás de Android: un nivel afuera (solo la pestaña visible).
  const rutaActiva = location.pathname === RUTA_SECTION[section];
  useEffect(() => {
    if (!rutaActiva || navStack.length <= 1) return;
    let handle: { remove: () => void } | null = null;
    let cancelled = false;
    void CapacitorApp.addListener('backButton', () => {
      setNavStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
    }).then((h) => {
      if (cancelled) h.remove();
      else handle = h;
    });
    return () => {
      cancelled = true;
      handle?.remove();
    };
  }, [rutaActiva, navStack]);

  const cargarSelecciones = async (): Promise<void> => {
    setSeleccionesLoading(true);
    try {
      await importarSelecciones().catch((e: unknown) => {
        console.warn('[EloFutbol] importación de selecciones falló, se lee el JSON/SQLite', e);
        return 0;
      });
      setSelecciones(await getSelecciones());
      try {
        await importarJugadoresSeleccion().catch((e: unknown) => {
          console.warn('[EloFutbol] importación de jugadores de selección falló', e);
          return 0;
        });
        await importarJugadoresUnificado().catch((e: unknown) => {
          console.warn('[EloFutbol] importación de jugadores unificados falló', e);
          return 0;
        });
      } catch (e) {
        console.warn('[EloFutbol] importarJugadoresSeleccion falló', e);
      }
    } catch (e) {
      console.warn('[EloFutbol] getSelecciones falló', e);
    } finally {
      setSeleccionesLoading(false);
    }
  };

  const cargarJugadores = async (anioCorte: number = anio): Promise<void> => {
    setJugadoresLoading(true);
    try {
      setGruposJugadores(await getJugadoresAgrupadosCorte(anioCorte));
    } catch {
      setGruposJugadores([]);
    } finally {
      setJugadoresLoading(false);
    }
  };

  const cargarEquipos2025 = async (): Promise<void> => {
    setEquipos2025Loading(true);
    try {
      setEquipos2025(await getHistoricoEquipos(ANIO_JUGADORES_SELECCIONES));
    } catch {
      setEquipos2025([]);
    } finally {
      setEquipos2025Loading(false);
    }
  };

  useEffect(() => {
    if (section !== 'clubes') void cargarSelecciones();
    if (section === 'clubes') void cargarEquipos2025();
    // Solo al montar: cada pestaña lleva su sección fija.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section]);

  // Jugadores se recalcula al cambiar el corte de año (nunca mezcla épocas).
  useEffect(() => {
    if (section === 'jugadores') void cargarJugadores(anio);
    // cargarJugadores lee el año por parámetro.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, anio]);

  // Selección abierta en el stack (para cargar sus alineaciones).
  const seleccionEnStack = useMemo(() => {
    for (let i = navStack.length - 1; i >= 0; i--) {
      const lvl = navStack[i];
      if (lvl.kind === 'seleccion' || lvl.kind === 'seleccion-partidos') {
        return lvl.seleccion;
      }
    }
    return null;
  }, [navStack]);

  useEffect(() => {
    if (!seleccionEnStack) {
      setAlineacionesMap({});
      return;
    }
    let alive = true;
    getAlineacionesPorSeleccion(seleccionEnStack.id)
      .then((map) => {
        if (alive) setAlineacionesMap(map);
      })
      .catch(() => {
        if (alive) setAlineacionesMap({});
      });
    return () => {
      alive = false;
    };
  }, [seleccionEnStack]);

  const handlePullRefresh = async (event: {
    detail: { complete: () => void };
  }) => {
    if (section !== 'clubes') await cargarSelecciones();
    if (section === 'jugadores') await cargarJugadores();
    event.detail.complete();
  };

  const handleRefreshButton = () => {
    if (section !== 'clubes') void cargarSelecciones();
    if (section === 'clubes') void cargarEquipos2025();
    if (section === 'jugadores') void cargarJugadores();
  };

  /**
   * Escudo del rival para un partido: primero el histórico verificado por
   * año (mapa en el servicio); si no hay, el actual del ranking por nombre.
   */
  const escudoPorPartido = (p: PartidoSeleccion): string | null => {
    const anio = Number(p.fecha.slice(0, 4)) || 0;
    return (
      escudoHistoricoRival(p.rivalId, anio) ??
      selecciones.find((s) => s.nombre === p.rival)?.escudo ??
      null
    );
  };

  const escudoSeleccionEnAnio = (seleccionId: number, anio: number): string | null =>
    escudoHistoricoRival(seleccionId, anio) ??
    selecciones.find((s) => s.id === seleccionId)?.escudo ??
    `https://img.a.transfermarkt.technology/wappen/big/${seleccionId}.png?lm=1`;

  /** Arma el Player de la ficha desde el registro unificado por id TM. */
  const playerDesdeUnificado = (
    u: Awaited<ReturnType<typeof getJugadorPorId>>,
    fallback: Player,
  ): Player => {
    if (!u) return fallback;
    return {
      ...fallback,
      name: u.nombre || fallback.name,
      position: u.posicion ?? fallback.position,
      normalizedPosition: u.posicion ?? fallback.normalizedPosition,
      club: u.clubActual ?? fallback.club,
      clubUrl: u.clubId
        ? `https://www.transfermarkt.com.ar/club/startseite/verein/${u.clubId}`
        : fallback.clubUrl,
      clubLogoUrl: u.clubId ? escudoPorClubId(u.clubId) : fallback.clubLogoUrl,
      nationality: u.nacionalidad ?? fallback.nationality,
      value: u.valorTexto ?? fallback.value,
      valueEur: u.valorEur ?? fallback.valueEur,
      photoUrl: u.fotoUrl ?? fallback.photoUrl,
      profileUrl:
        u.tmId > 0
          ? `https://www.transfermarkt.com.ar/jugador/profil/spieler/${u.tmId}`
          : fallback.profileUrl,
    };
  };

  /** Apertura por id desde el ranking global (registro unificado). */
  const openJugadorGlobal = async (j: JugadorGlobal) => {
    const u = j.tmId != null ? await getJugadorPorId(j.tmId) : null;
    const escudoSel = selecciones.find((s) => s.id === j.seleccionId)?.escudo ?? '';
    const fallback: Player = {
      name: j.nombre,
      age: '',
      position: j.posicion,
      normalizedPosition: j.posicion,
      club: j.seleccionNombre,
      clubUrl:
        j.seleccionId != null
          ? `https://www.transfermarkt.com.ar/x/startseite/verein/${j.seleccionId}`
          : '',
      clubLogoUrl: escudoSel,
      nationality: j.seleccionNombre,
      value: '',
      valueEur: null,
      photoUrl: j.foto ?? fotoJugador(j.tmId) ?? '',
      profileUrl:
        j.tmId != null ? `https://www.transfermarkt.com.ar/jugador/profil/spieler/${j.tmId}` : '',
    };
    const player = u
      ? {
          ...playerDesdeUnificado(u, fallback),
          club: j.seleccionNombre,
          clubLogoUrl: escudoSel,
        }
      : fallback;
    push({
      kind: 'jugador',
      jugador: {
        player,
        elo: Math.round(j.eloGlobal),
        flagUrl: urlBanderaSeleccion(u?.seleccionId ?? j.seleccionId),
        partidos:
          anio === ANIO_JUGADORES_SELECCIONES
            ? getPartidosDeJugador(j.tmId ?? 0)
            : getPartidosDeJugadorBaseDatos(j.tmId ?? 0, anio),
      },
    });
  };

  /** Tocar un jugador en la alineación: reemplaza el partido por su ficha (back vuelve al partido). */
  const handlePlayerTap = async (j: JugadorPartido, lado: 'propia' | 'rival', ctx: PartidoCtx) => {
    const esPropia = lado === 'propia';
    const u = j.tmId != null ? await getJugadorPorId(j.tmId) : null;
    const clubNombre = esPropia ? ctx.propiaNombre : ctx.partido.rival;
    const fallback: Player = {
      name: j.nombre,
      age: '',
      position: j.posicion ?? '',
      normalizedPosition: j.posicion ?? '',
      club: clubNombre,
      clubUrl: `https://www.transfermarkt.com.ar/x/startseite/verein/${
        esPropia ? ctx.propiaId ?? '' : ctx.partido.rivalId ?? ''
      }`,
      clubLogoUrl: (esPropia ? ctx.escudoPropiaUrl : ctx.escudoRivalUrl) ?? '',
      nationality: clubNombre,
      value: '',
      valueEur: null,
      photoUrl: j.foto ?? fotoJugador(j.tmId) ?? '',
      profileUrl:
        j.tmId != null ? `https://www.transfermarkt.com.ar/jugador/profil/spieler/${j.tmId}` : '',
    };
    const player = u
      ? {
          ...playerDesdeUnificado(u, fallback),
          club: fallback.club,
          clubLogoUrl: fallback.clubLogoUrl,
        }
      : fallback;
    push({
      kind: 'jugador',
      jugador: {
        player,
        elo: 0,
        flagUrl: urlBanderaSeleccion(
          u?.seleccionId ?? (esPropia ? ctx.propiaId : ctx.partido.rivalId ?? null),
        ),
        partidos:
          anio === ANIO_JUGADORES_SELECCIONES
            ? getPartidosDeJugador(j.tmId ?? 0)
            : getPartidosDeJugadorBaseDatos(j.tmId ?? 0, anio),
      },
    });
  };

  const abrirPartidoDeJugador = (item: PartidoDeJugador) => {
    const anio = Number(item.partido.fecha.slice(0, 4)) || 0;
    push({
      kind: 'partido',
      partido: item.partido,
      alineacion: item.alineacion,
      propiaNombre: item.seleccionNombre,
      propiaId: item.seleccionId,
      escudoPropiaUrl: escudoSeleccionEnAnio(item.seleccionId, anio),
      escudoRivalUrl: item.partido.rivalId ? escudoSeleccionEnAnio(item.partido.rivalId, anio) : null,
      banderaPropiaUrl: urlBanderaSeleccion(item.seleccionId),
      banderaRivalUrl: urlBanderaSeleccion(item.partido.rivalId ?? null),
    });
  };

  const abrirPartidoDeSeleccion = (seleccion: SeleccionSummary, partido: PartidoSeleccion) => {
    const anio = Number(partido.fecha.slice(0, 4)) || 0;
    push({
      kind: 'partido',
      partido,
      alineacion: alineacionesMap[`${partido.fecha}|${partido.rival}`] ?? null,
      propiaNombre: seleccion.nombre,
      propiaId: seleccion.id,
      escudoPropiaUrl: escudoSeleccionEnAnio(seleccion.id, anio),
      escudoRivalUrl: escudoPorPartido(partido),
      banderaPropiaUrl: urlBanderaSeleccion(seleccion.id),
      banderaRivalUrl: urlBanderaSeleccion(partido.rivalId ?? null),
    });
  };

  const abrirPartidoDeClub = (clubId: number, partido: PartidoSeleccion) => {
    const detalle = getClubDetalleCorte(clubId, anio);
    push({
      kind: 'partido',
      partido,
      alineacion: null,
      propiaNombre: detalle?.nombre ?? '',
      propiaId: null,
      escudoPropiaUrl: detalle?.escudo ?? null,
      escudoRivalUrl: partido.rivalId ? escudoPorClubId(partido.rivalId) : null,
      banderaPropiaUrl: null,
      banderaRivalUrl: null,
    });
  };

  const nombreClub = (clubId: number): string =>
    anio === ANIO_JUGADORES_SELECCIONES
      ? equipos2025.find((e) => e.id === clubId)?.nombre ?? 'Club'
      : getClubDetalleCorte(clubId, anio)?.nombre ?? 'Club';

  // Título único por nivel (sin títulos repetidos).
  const tituloNivel = (lvl: NavLevel): string => {
    switch (lvl.kind) {
      case 'root':
        return TITULO_ROOT[section];
      case 'seleccion':
        return lvl.seleccion.nombre;
      case 'seleccion-partidos':
        return 'Partidos';
      case 'club':
        return nombreClub(lvl.clubId);
      case 'club-partidos':
        return 'Partidos';
      case 'club-plantilla':
        return 'Plantilla';
      case 'jugador':
        return lvl.jugador.player.name || 'Jugador';
      case 'partido':
        return 'Partido';
    }
  };

  const cargando = section === 'jugadores' ? jugadoresLoading : seleccionesLoading;

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar className="home-toolbar">
          <IonTitle>{tituloNivel(top)}</IonTitle>
          <IonButtons slot="end">
            <IonButton
              onClick={handleRefreshButton}
              disabled={section !== 'clubes' && cargando}
              aria-label="Recargar datos"
            >
              {section !== 'clubes' && cargando ? (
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

        <div style={{ padding: '16px' }}>
          {top.kind !== 'partido' && top.kind !== 'jugador' && (
            <AnioSelector anio={anio} anios={anios} onChange={cambiarAnio} />
          )}

          {top.kind === 'root' && section === 'selecciones' && (
            <div>
              <div style={{ marginBottom: '12px', fontSize: '13px', color: '#C8E6C9' }}>
                {selecciones.length} selecciones · ordenadas por ELO
              </div>
              {seleccionesLoading && selecciones.length === 0 ? (
                <p style={{ textAlign: 'center', color: '#B9D8BC', padding: '32px 16px' }}>
                  Cargando selecciones…
                </p>
              ) : selecciones.length === 0 ? (
                <p style={{ textAlign: 'center', color: '#B9D8BC', padding: '24px' }}>
                  Sin selecciones cargadas todavía.
                </p>
              ) : (
                <IonList lines="none" style={{ background: 'transparent' }}>
                  {cortes.map((c) => (
                    <SeleccionRow
                      key={c.seleccion.id}
                      seleccion={c.seleccion}
                      corte={c}
                      onOpen={(seleccion) => push({ kind: 'seleccion', seleccion })}
                    />
                  ))}
                </IonList>
              )}
            </div>
          )}

          {top.kind === 'root' && section === 'clubes' && (
            <div>
              <div style={{ marginBottom: '12px', fontSize: '13px', color: '#C8E6C9' }}>
                {clubesCorte.length} clubes · ordenados por ELO
              </div>
              {equipos2025Loading && anio === ANIO_JUGADORES_SELECCIONES && clubesCorte.length === 0 ? (
                <p style={{ textAlign: 'center', color: '#B9D8BC', padding: '24px' }}>
                  Cargando clubes…
                </p>
              ) : clubesCorte.length === 0 ? (
                <p style={{ textAlign: 'center', color: '#B9D8BC', padding: '24px' }}>
                  Sin datos para este año.
                </p>
              ) : (
                <IonList lines="none" style={{ background: 'transparent' }}>
                  {clubesCorte.map((club, index) => (
                    <ClubRow
                      key={club.clubId}
                      club={club}
                      rank={index + 1}
                      onOpen={(c) => push({ kind: 'club', clubId: c.clubId })}
                    />
                  ))}
                </IonList>
              )}
            </div>
          )}

          {top.kind === 'root' && section === 'jugadores' && (
            <div>
              {jugadoresLoading && gruposJugadores.length === 0 ? (
                <p style={{ textAlign: 'center', color: '#B9D8BC', padding: '24px' }}>
                  Cargando jugadores…
                </p>
              ) : gruposJugadores.every((g) => g.jugadores.length === 0) ? (
                <div className="sin-datos-box">
                  <IonIcon icon={personOutline} className="sin-datos-icon" />
                  <p className="sin-datos">Sin datos para este año.</p>
                </div>
              ) : (
                gruposJugadores
                  .filter((g) => g.jugadores.length > 0)
                  .map((g) => (
                    <div key={g.titulo}>
                      <h3 className="detalle-section-title">{g.titulo}</h3>
                      <IonList lines="none" style={{ background: 'transparent' }}>
                        {g.jugadores.map((j) => (
                          <JugadorGlobalRow
                            key={`${j.seleccionId ?? 's'}-${j.tmId ?? j.nombre}`}
                            jugador={j}
                            escudoUrl={selecciones.find((s) => s.id === j.seleccionId)?.escudo ?? null}
                            banderaUrl={urlBanderaSeleccion(j.seleccionId)}
                            onOpen={openJugadorGlobal}
                          />
                        ))}
                      </IonList>
                    </div>
                  ))
              )}
            </div>
          )}

          {top.kind === 'seleccion' && (
            <SeleccionDetalle
              seleccion={top.seleccion}
              anio={anio}
              corte={corteSeleccion(top.seleccion, anio)}
              onBack={pop}
              backLabel="Todas las selecciones"
              onVerPartidos={() => push({ kind: 'seleccion-partidos', seleccion: top.seleccion })}
            />
          )}

          {top.kind === 'seleccion-partidos' && (
            <div>
              <IonButton
                fill="clear"
                color="success"
                onClick={pop}
                style={{ marginBottom: '8px' }}
              >
                <IonIcon slot="start" icon={arrowBackOutline} />
                {top.seleccion.nombre}
              </IonButton>
              {(() => {
                const corte = corteSeleccion(top.seleccion, anio);
                const lista = partidosDeAnioCorte(top.seleccion, anio, corte);
                if (lista.length === 0) {
                  return (
                    <p className="sin-datos">
                      {corte.enRecalculo
                        ? 'Sin datos para este año. ELO histórico en recálculo.'
                        : 'Sin datos para este año.'}
                    </p>
                  );
                }
                return (
                  <div>
                    {lista.slice(0, partidosVisible).map((p, i) => (
                      <PartidoRow
                        key={`${p.fecha}-${p.rival}-${p.gf}-${p.gc}-${i}`}
                        partido={p}
                        escudoUrl={escudoPorPartido(p)}
                        alineacion={alineacionesMap[`${p.fecha}|${p.rival}`] ?? null}
                        onOpenPartido={(partido) => abrirPartidoDeSeleccion(top.seleccion, partido)}
                      />
                    ))}
                    {partidosVisible < lista.length && (
                      <div style={{ textAlign: 'center', padding: '8px 0 4px' }}>
                        <IonButton
                          color="success"
                          fill="outline"
                          onClick={() => setPartidosVisible((c) => c + 15)}
                        >
                          Mostrar más ({Math.min(partidosVisible, lista.length)} de {lista.length})
                        </IonButton>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          )}

          {top.kind === 'club' &&
            (anio === ANIO_JUGADORES_SELECCIONES ? (
              <ClubDetalleModerno
                equipo={equipos2025.find((e) => e.id === top.clubId) ?? null}
                onBack={pop}
                onPush={push}
                clubId={top.clubId}
              />
            ) : (
              <ClubDetalle clubId={top.clubId} anio={anio} onBack={pop} onPush={push} />
            ))}

          {top.kind === 'club-partidos' && (
            <div>
              <IonButton
                fill="clear"
                color="success"
                onClick={pop}
                style={{ marginBottom: '8px' }}
              >
                <IonIcon slot="start" icon={arrowBackOutline} />
                {nombreClub(top.clubId)}
              </IonButton>
              {(() => {
                const detalle =
                  anio === ANIO_JUGADORES_SELECCIONES ? null : getClubDetalleCorte(top.clubId, anio);
                if (!detalle || detalle.partidos.length === 0) {
                  return <p className="sin-datos">Sin datos para este año.</p>;
                }
                const desc = [...detalle.partidos].reverse();
                return (
                  <div>
                    {desc.slice(0, partidosVisible).map((p, i) => (
                      <PartidoRow
                        key={`${p.fecha}-${p.rival}-${p.gf}-${p.gc}-${i}`}
                        partido={p}
                        escudoUrl={p.rivalId ? escudoPorClubId(p.rivalId) : null}
                        alineacion={null}
                        onOpenPartido={(partido) => abrirPartidoDeClub(top.clubId, partido)}
                      />
                    ))}
                    {partidosVisible < desc.length && (
                      <div style={{ textAlign: 'center', padding: '8px 0 4px' }}>
                        <IonButton
                          color="success"
                          fill="outline"
                          onClick={() => setPartidosVisible((c) => c + 15)}
                        >
                          Mostrar más ({Math.min(partidosVisible, desc.length)} de {desc.length})
                        </IonButton>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          )}

          {top.kind === 'club-plantilla' && (
            <div>
              <IonButton
                fill="clear"
                color="success"
                onClick={pop}
                style={{ marginBottom: '8px' }}
              >
                <IonIcon slot="start" icon={arrowBackOutline} />
                {nombreClub(top.clubId)}
              </IonButton>
              <div className="sin-datos-box">
                <IonIcon icon={personOutline} className="sin-datos-icon" />
                <p className="sin-datos">Sin datos de jugadores para este club todavía.</p>
              </div>
            </div>
          )}
        </div>
      </IonContent>

      {top.kind === 'partido' && (
        <MatchDetailModal
          partido={top.partido}
          alineacion={top.alineacion}
          seleccionNombre={top.propiaNombre}
          escudoPropiaUrl={top.escudoPropiaUrl}
          escudoRivalUrl={top.escudoRivalUrl}
          banderaPropiaUrl={top.banderaPropiaUrl}
          banderaRivalUrl={top.banderaRivalUrl}
          onClose={pop}
          onPlayerTap={(j, lado) => void handlePlayerTap(j, lado, top)}
        />
      )}
      {top.kind === 'jugador' && (
        <PlayerDetail
          player={top.jugador.player}
          elo={top.jugador.elo}
          flagUrl={top.jugador.flagUrl}
          isOpen
          onClose={pop}
          partidos={top.jugador.partidos}
          onOpenPartido={abrirPartidoDeJugador}
        />
      )}
    </IonPage>
  );
};

/** Detalle de una selección (nivel 1 del Esqueleto Selecciones), al corte del año. */
const SeleccionDetalle: React.FC<{
  seleccion: SeleccionSummary;
  anio: number;
  corte: SeleccionCorte;
  onBack: () => void;
  backLabel: string;
  onVerPartidos: () => void;
}> = ({ seleccion: selectedSeleccion, anio, corte, onBack, backLabel, onVerPartidos }) => {
  const detallePlantilla = corte.enRecalculo ? null : (selectedSeleccion.plantilla ?? null);
  const detalleLogros = selectedSeleccion.logros ?? null;
  const mundialesGanados =
    detalleLogros == null
      ? null
      : detalleLogros
          .filter((l) => /mundo/i.test(l.torneo))
          .reduce((n, l) => n + l.cantidad, 0);
  const titulosTotales =
    detalleLogros == null ? null : detalleLogros.reduce((n, l) => n + l.cantidad, 0);

  // Serie cortada en el año elegido: nunca muestra años posteriores al corte.
  const histData = (selectedSeleccion.eloPorAnio ?? []).filter((y) => y.anio <= anio);
  const histStats =
    !corte.enRecalculo && histData.length > 0
      ? {
          victorias: histData.reduce((n, y) => n + y.victorias, 0),
          empates: histData.reduce((n, y) => n + y.empates, 0),
          derrotas: histData.reduce((n, y) => n + y.derrotas, 0),
          pj: histData.reduce((n, y) => n + y.pj, 0),
          gf: histData.reduce((n, y) => n + y.gf, 0),
          gc: histData.reduce((n, y) => n + y.gc, 0),
        }
      : null;

  const cantidadPartidos = partidosDeAnioCorte(selectedSeleccion, anio, corte).length;

  return (
    <div>
      <IonButton fill="clear" color="success" onClick={onBack} style={{ marginBottom: '8px' }}>
        <IonIcon slot="start" icon={arrowBackOutline} />
        {backLabel}
      </IonButton>
      <div className="player-card seleccion-detalle-card">
        <SeleccionEscudo seleccion={selectedSeleccion} className="seleccion-detalle-escudo" />
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 style={{ color: '#F5FBF5', margin: 0, fontSize: '20px', fontWeight: 700 }}>
            {selectedSeleccion.nombre}
          </h2>
          <p style={{ color: '#B9D8BC', margin: '4px 0 0' }}>
            {selectedSeleccion.confederacion || 'Confederación s/d'}
            {selectedSeleccion.rankingFifa != null
              ? ` · Ranking FIFA #${selectedSeleccion.rankingFifa}`
              : ''}
          </p>
          {corte.enRecalculo && (
            <p style={{ color: '#FFD54F', margin: '4px 0 0', fontSize: '12px', fontWeight: 700 }}>
              ELO histórico en recálculo
            </p>
          )}
        </div>
        <div
          className={`elo-text elo-text-big ${eloClass(corte.elo)}`}
          title={corte.enRecalculo ? 'ELO histórico en recálculo' : `ELO al cierre de ${anio}`}
        >
          {Math.round(corte.elo)}
          <span className="elo-text-label">ELO</span>
        </div>
      </div>

      {corte.enRecalculo ? (
        <div className="player-card" style={{ padding: '14px 16px', marginTop: '12px' }}>
          <p className="sin-datos" style={{ margin: 0 }}>
            ELO histórico en recálculo: todavía no hay cálculo multilateral para {anio}.
          </p>
        </div>
      ) : histStats ? (
        <>
          <h3 className="detalle-section-title">Rendimiento histórico</h3>
          <div className="player-card" style={{ padding: '14px 16px' }}>
            <div className="rendimiento-stats">
              V{histStats.victorias} E{histStats.empates} D{histStats.derrotas}
              {' · '}
              {histStats.pj} PJ · GF {histStats.gf} · GC {histStats.gc}
            </div>
            <EloChart data={histData} />
            <p className="rendimiento-caption">
              ELO al cierre de cada año · {histData[0].anio}–
              {histData[histData.length - 1].anio}
            </p>
          </div>
        </>
        ) : null}

      <h3 className="detalle-section-title">Partidos</h3>
      <IonButton color="success" fill="outline" expand="block" onClick={onVerPartidos}>
        {cantidadPartidos > 0 ? `Ver ${cantidadPartidos} partidos` : 'Ver partidos'}
      </IonButton>

      <h3 className="detalle-section-title">Plantilla</h3>
      <div className="plantilla-grid">
        <div className="stat-cell">
          <div className="stat-label">Jugadores</div>
          <div className="stat-value">{detallePlantilla?.jugadores ?? '—'}</div>
        </div>
        <div className="stat-cell">
          <div className="stat-label">Edad media</div>
          <div className="stat-value">
            {detallePlantilla?.edadMedia != null
              ? formatEdad(detallePlantilla.edadMedia)
              : '—'}
          </div>
        </div>
        <div className="stat-cell">
          <div className="stat-label">Valor de plantilla</div>
          <div className="stat-value">{detallePlantilla?.valorTotal ?? '—'}</div>
        </div>
        <div className="stat-cell">
          <div className="stat-label">Última formación</div>
          <div className="stat-value stat-value-sm">Sin datos todavía</div>
        </div>
      </div>

      <h3 className="detalle-section-title">Logros</h3>
      {detalleLogros != null && detalleLogros.length > 0 ? (
        <div className="logros-grid">
          {detalleLogros.map((l) => (
            <LogroCard key={l.torneo} logro={l} />
          ))}
        </div>
      ) : (
        <div className="sin-datos-box">
          <IonIcon icon={trophyOutline} className="sin-datos-icon" />
          <p className="sin-datos">
            {detalleLogros == null ? 'Sin datos todavía.' : 'Sin títulos registrados.'}
          </p>
        </div>
      )}

      <h3 className="detalle-section-title">Historia</h3>
      <div className="player-card" style={{ padding: '6px 16px' }}>
        <div className="historia-row">
          <span className="historia-label">Fundación</span>
          <span className="historia-value">{selectedSeleccion.fundacion ?? '—'}</span>
        </div>
        <div className="historia-row">
          <span className="historia-label">Mundiales ganados</span>
          <span className="historia-value">{mundialesGanados ?? '—'}</span>
        </div>
        <div className="historia-row">
          <span className="historia-label">Títulos totales</span>
          <span className="historia-value">{titulosTotales ?? '—'}</span>
        </div>
      </div>
    </div>
  );
};

/** Detalle de un club multilateral (nivel 1 del Esqueleto Clubes), al corte del año. */
const ClubDetalle: React.FC<{
  clubId: number;
  anio: number;
  onBack: () => void;
  onPush: (level: NavLevel) => void;
}> = ({ clubId, anio, onBack, onPush }) => {
  const detalle = getClubDetalleCorte(clubId, anio);

  if (!detalle) {
    return (
      <div>
        <IonButton fill="clear" color="success" onClick={onBack} style={{ marginBottom: '8px' }}>
          <IonIcon slot="start" icon={arrowBackOutline} />
          Clubes
        </IonButton>
        <p className="sin-datos">Sin datos para este año.</p>
      </div>
    );
  }

  const escudoSrc = escudoBig(detalle.escudo);

  return (
    <div>
      <IonButton fill="clear" color="success" onClick={onBack} style={{ marginBottom: '8px' }}>
        <IonIcon slot="start" icon={arrowBackOutline} />
        Clubes
      </IonButton>
      <div className="player-card seleccion-detalle-card">
        {detalle.escudo ? (
          <img
            className="seleccion-detalle-escudo"
            src={escudoSrc}
            alt={`Escudo de ${detalle.nombre}`}
            loading="lazy"
          />
        ) : (
          <SinEscudo grande label={`Sin escudo de ${detalle.nombre}`} />
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 style={{ color: '#F5FBF5', margin: 0, fontSize: '20px', fontWeight: 700 }}>
            {detalle.nombre}
          </h2>
          <p style={{ color: '#B9D8BC', margin: '4px 0 0' }}>
            {detalle.primerAnio > 0 && detalle.ultimoAnio > 0
              ? `${detalle.primerAnio}–${detalle.ultimoAnio}`
              : 'Sin años cargados'}
          </p>
        </div>
        <div className={`elo-text elo-text-big ${eloClass(detalle.elo)}`} title="ELO del club">
          {Math.round(detalle.elo)}
          <span className="elo-text-label">ELO</span>
        </div>
      </div>

      <div className="player-card" style={{ padding: '14px 16px', marginTop: '12px' }}>
        <div className="rendimiento-stats">
          V{detalle.victorias} E{detalle.empates} D{detalle.derrotas}
          {' · '}
          {detalle.pj} PJ · GF {detalle.gf} · GC {detalle.gc}
        </div>
      </div>

      <h3 className="detalle-section-title">Competiciones</h3>
      {detalle.competiciones.length > 0 ? (
        <div className="player-card" style={{ padding: '6px 16px' }}>
          {detalle.competiciones.map((c) => (
            <div key={c.nombre} className="historia-row">
              <span className="historia-label">{c.nombre}</span>
              <span className="historia-value">{c.pj} PJ</span>
            </div>
          ))}
        </div>
      ) : (
        <p className="sin-datos">Sin competiciones cargadas todavía.</p>
      )}

      <h3 className="detalle-section-title">Partidos</h3>
      <IonButton
        color="success"
        fill="outline"
        expand="block"
        onClick={() => onPush({ kind: 'club-partidos', clubId })}
      >
        {detalle.partidos.length > 0
          ? `Ver ${detalle.partidos.length} partidos`
          : 'Ver partidos'}
      </IonButton>

      <h3 className="detalle-section-title">Plantilla</h3>
      <IonButton
        color="success"
        fill="outline"
        expand="block"
        onClick={() => onPush({ kind: 'club-plantilla', clubId })}
      >
        Ver plantilla
      </IonButton>
    </div>
  );
};

/** Detalle de un club moderno 2025 (liga argentina): sin partidos cargados en la Base de Datos. */
const ClubDetalleModerno: React.FC<{
  equipo: TeamSummary | null;
  clubId: number;
  onBack: () => void;
  onPush: (level: NavLevel) => void;
}> = ({ equipo, clubId, onBack, onPush }) => {
  if (!equipo) {
    return (
      <div>
        <IonButton fill="clear" color="success" onClick={onBack} style={{ marginBottom: '8px' }}>
          <IonIcon slot="start" icon={arrowBackOutline} />
          Clubes
        </IonButton>
        <p className="sin-datos">Sin datos para este año.</p>
      </div>
    );
  }

  return (
    <div>
      <IonButton fill="clear" color="success" onClick={onBack} style={{ marginBottom: '8px' }}>
        <IonIcon slot="start" icon={arrowBackOutline} />
        Clubes
      </IonButton>
      <div className="player-card seleccion-detalle-card">
        {equipo.escudo ? (
          <img
            className="seleccion-detalle-escudo"
            src={escudoBig(equipo.escudo)}
            alt={`Escudo de ${equipo.nombre}`}
            loading="lazy"
          />
        ) : (
          <SinEscudo grande label={`Sin escudo de ${equipo.nombre}`} />
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 style={{ color: '#F5FBF5', margin: 0, fontSize: '20px', fontWeight: 700 }}>
            {equipo.nombre}
          </h2>
        </div>
        <div className={`elo-text elo-text-big ${eloClass(equipo.elo)}`} title="ELO del club">
          {Math.round(equipo.elo)}
          <span className="elo-text-label">ELO</span>
        </div>
      </div>

      <div className="player-card" style={{ padding: '14px 16px', marginTop: '12px' }}>
        <div className="rendimiento-stats">
          V{equipo.victorias} E{equipo.empates} D{equipo.derrotas}
          {' · '}
          {equipo.played} PJ
          {equipo.puntos > 0 ? ` · ${equipo.puntos} pts` : ''}
        </div>
      </div>

      <h3 className="detalle-section-title">Partidos</h3>
      <p className="sin-datos">Sin datos para este año.</p>

      <h3 className="detalle-section-title">Plantilla</h3>
      <IonButton
        color="success"
        fill="outline"
        expand="block"
        onClick={() => onPush({ kind: 'club-plantilla', clubId })}
      >
        Ver plantilla
      </IonButton>
    </div>
  );
};

export default Home;
