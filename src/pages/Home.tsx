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
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import {
  arrowBackOutline,
  chevronBackOutline,
  chevronForwardOutline,
  closeOutline,
  football,
  personOutline,
  refreshOutline,
  swapHorizontal,
  trophyOutline,
} from 'ionicons/icons';
import { App as CapacitorApp } from '@capacitor/app';
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import {
  AVAILABLE_HISTORICAL_YEARS,
  getHistoricoEquipos,
  escudoHistoricoRival,
  escudoPorClubId,
  fotoJugador,
  getAlineacionesPorSeleccion,
  getAnioBaseDatosActual,
  getAniosJugadores,
  getJugadoresGlobal,
  getSelecciones,
  getTorneosNacionales,
  getJugadorPorId,
  importarHistorialAnual,
  importarJugadoresSeleccion,
  importarJugadoresUnificado,
  importarSelecciones,
  importarTorneosNacionales,
  POSICIONES_JUGADOR,
  setAnioBaseDatosActual,
  urlBanderaSeleccion,
  type AlineacionPartido,
  type EloAnio,
  type JugadorGlobal,
  type JugadorPartido,
  type LogroSeleccion,
  type PartidoSeleccion,
  type SeleccionSummary,
  type TeamSummary,
  type TorneoNacional,
} from '../services/elo.service';
import PlayerDetail from './PlayerDetail';
import type { Player } from '../types/transfermarkt';

import './Home.css';

type ViewMode = 'selecciones' | 'equipos' | 'jugadores';

function iniciales(nombre: string): string {
  return nombre
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}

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

// --------------------------------------------------------------------
// Filas
// --------------------------------------------------------------------

/** Fila del ranking de Jugadores: ELO global individual por posición. */
const JugadorGlobalRow: React.FC<{
  jugador: JugadorGlobal;
  rank: number;
  escudoUrl?: string | null;
  banderaUrl?: string | null;
  onOpen: (jugador: JugadorGlobal) => void;
}> = ({ jugador: j, rank, escudoUrl, banderaUrl, onOpen }) => {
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
      <span className="rank-tag">#{rank}</span>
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
        ) : escudoUrl && !shieldError ? (
          <img
            className="club-shield-solo"
            src={escudoUrl}
            alt=""
            loading="lazy"
            onError={() => setShieldError(true)}
          />
        ) : null}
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

const TeamRow: React.FC<{ equipo: TeamSummary; rank: number }> = ({ equipo, rank }) => {
  const [imgError, setImgError] = useState(false);
  const [bigFailed, setBigFailed] = useState(false);

  useEffect(() => {
    setImgError(false);
    setBigFailed(false);
  }, [equipo.escudo]);

  const shieldSrc = bigFailed ? equipo.escudo : escudoBig(equipo.escudo);

  return (
    <IonItem className="player-card team-card" lines="none">
      <span className="rank-tag">#{rank}</span>
      <div slot="start" className="team-shield-wrap">
        {equipo.escudo && !imgError ? (
          <img
            className="team-shield"
            src={shieldSrc}
            alt=""
            loading="lazy"
            onError={() => {
              // Primero cae a la variante original (small); si esa también
              // falla, se oculta y quedan las iniciales.
              if (!bigFailed && shieldSrc !== equipo.escudo) setBigFailed(true);
              else setImgError(true);
            }}
          />
        ) : (
          <div className="avatar-initials avatar-initials-sm" aria-hidden="true">
            {iniciales(equipo.nombre)}
          </div>
        )}
      </div>

      <IonLabel>
        <h2 style={{ color: '#F5FBF5', fontWeight: 700, fontSize: '17px' }}>{equipo.nombre}</h2>
        <p style={{ color: '#B9D8BC' }}>
          V{equipo.victorias} E{equipo.empates} D{equipo.derrotas}
          {equipo.played > 0 ? ` · ${equipo.played} PJ` : ''}
          {equipo.puntos > 0 ? ` · ${equipo.puntos} pts` : ''}
        </p>
      </IonLabel>

      <div slot="end">
        <div className={`elo-badge ${eloClass(equipo.elo)}`} title="ELO histórico del equipo">
          <span className="elo-value">{Math.round(equipo.elo)}</span>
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
    <div className="avatar-initials avatar-initials-sm" aria-hidden="true">
      {iniciales(seleccion.nombre)}
    </div>
  );
};

const SeleccionRow: React.FC<{
  seleccion: SeleccionSummary;
  onOpen: (seleccion: SeleccionSummary) => void;
}> = ({ seleccion, onOpen }) => (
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
      </p>
    </IonLabel>

    <div slot="end">
      <div className={`elo-text ${eloClass(seleccion.elo)}`} title="ELO de la selección">
        {Math.round(seleccion.elo)}
        <span className="elo-text-label">ELO</span>
      </div>
    </div>
  </IonItem>
);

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

const CATEGORIA_TORNEO_LABEL: Record<TorneoNacional['categoria'], string> = {
  primera: 'Primera categoría',
  segunda: 'Segunda categoría',
  copa: 'Copa nacional',
  supercopa: 'Supercopa nacional',
  otra: 'Otro torneo',
};

const CATEGORIA_TORNEO_ORDER: Record<TorneoNacional['categoria'], number> = {
  primera: 0,
  segunda: 1,
  copa: 2,
  supercopa: 3,
  otra: 4,
};

/**
 * Tarjeta de un torneo nacional con su emblema. Si abre el ranking de
 * Equipos se marca con ›; si no, expande el mensaje honesto según categoría.
 */
const TorneoCard: React.FC<{
  torneo: TorneoNacional;
  abreEquipos: boolean;
  expanded: boolean;
  onToggle: (torneo: TorneoNacional) => void;
}> = ({ torneo, abreEquipos, expanded, onToggle }) => {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [torneo.logo]);

  const mensaje =
    torneo.categoria === 'primera' || torneo.categoria === 'segunda'
      ? 'Sin equipos cargados todavía para esta liga.'
      : 'Sin datos todavía.';

  return (
    <div>
      <div
        className="player-card torneo-card"
        role="button"
        tabIndex={0}
        onClick={() => onToggle(torneo)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') onToggle(torneo);
        }}
      >
        {torneo.logo && !imgError ? (
          <img
            className="torneo-logo"
            src={torneo.logo}
            alt=""
            loading="lazy"
            onError={() => setImgError(true)}
          />
        ) : (
          <IonIcon icon={trophyOutline} className="torneo-logo-fallback" aria-hidden="true" />
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="torneo-cat">{CATEGORIA_TORNEO_LABEL[torneo.categoria]}</div>
          <div className="torneo-name">{torneo.nombre}</div>
        </div>
        <span style={{ color: '#B9D8BC' }}>
          {abreEquipos ? '›' : expanded ? '▾' : '▸'}
        </span>
      </div>
      {expanded && !abreEquipos && <p className="torneo-msg">{mensaje}</p>}
    </div>
  );
};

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
 * Exportada: la reutiliza la pestaña Base de Datos para sus partidos. */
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

  // Siempre se puede abrir el detalle del partido (con cabecera y, si
  // existen, cronología/alineaciones/stats). Sin alineación el modal muestra
  // los mensajes "Sin … disponible" en lugar de quedar inerte.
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
// Pantalla principal
// --------------------------------------------------------------------

const Home: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();

  const [viewMode, setViewMode] = useState<ViewMode>('selecciones');
  const [selectedYear, setSelectedYear] = useState<number>(2025);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [historicoEquipos, setHistoricoEquipos] = useState<TeamSummary[]>([]);
  const [expandedTorneo, setExpandedTorneo] = useState<string | null>(null);

  const [selecciones, setSelecciones] = useState<SeleccionSummary[]>([]);
  const [seleccionesLoading, setSeleccionesLoading] = useState(true);
  const [seleccionSearch, setSeleccionSearch] = useState('');
  const [selectedSeleccion, setSelectedSeleccion] = useState<SeleccionSummary | null>(null);
  const [torneosPorSeleccion, setTorneosPorSeleccion] = useState<
    Record<number, TorneoNacional[]>
  >({});
  const [partidoYear, setPartidoYear] = useState<number | null>(null);
  const [partidosVisible, setPartidosVisible] = useState(15);
  // Jugadores: ELO global individual por posición. El año arranca en el
  // elegido en Base de Datos (compartido vía servicio/localStorage).
  const aniosJugadores = useMemo(() => getAniosJugadores(), []);
  const [jugadoresAnio, setJugadoresAnio] = useState<number>(() => {
    const guardado = getAnioBaseDatosActual();
    return guardado != null && getAniosJugadores().includes(guardado)
      ? guardado
      : (getAniosJugadores()[0] ?? 1872);
  });
  const [jugadoresPosicion, setJugadoresPosicion] = useState<string>(POSICIONES_JUGADOR[0]);
  const [jugadoresGlobal, setJugadoresGlobal] = useState<JugadorGlobal[]>([]);
  const [jugadoresGlobalLoading, setJugadoresGlobalLoading] = useState(false);
  const [alineacionesMap, setAlineacionesMap] = useState<Record<string, AlineacionPartido>>({});

  const [teamSearch, setTeamSearch] = useState('');

  /**
   * Pila de modales activos. Solo se renderiza la cima, así nunca quedan
   * capas fantasma montadas: abrir jugador sobre partido apila y cerrar
   * (o botón atrás) vuelve exactamente al partido.
   */
  type ModalEntry =
    | { kind: 'partido'; partido: PartidoSeleccion }
    | { kind: 'jugador'; player: Player; elo: number; flagUrl?: string | null };

  const [modalStack, setModalStack] = useState<ModalEntry[]>([]);
  const topModal = modalStack.length > 0 ? modalStack[modalStack.length - 1] : null;
  const selectedPartido =
    topModal?.kind === 'partido' ? topModal.partido : null;

  const pushModal = (entry: ModalEntry) =>
    setModalStack((prev) => (prev.some((m) => m === entry) ? prev : [...prev, entry]));
  const popModal = () =>
    setModalStack((prev) => (prev.length > 0 ? prev.slice(0, -1) : prev));

  // Botón atrás de Android: cierra la cima de la pila.
  useEffect(() => {
    if (modalStack.length === 0) return;
    let handle: { remove: () => void } | null = null;
    let cancelled = false;
    CapacitorApp.addListener('backButton', () => {
      popModal();
    }).then((h) => {
      if (cancelled) h.remove();
      else handle = h;
    });
    return () => {
      cancelled = true;
      handle?.remove();
    };
  }, [modalStack]);

  // Sincronizar viewMode con el query param ?view= de la URL (bottom nav).
  useEffect(() => {
    const v = new URLSearchParams(location.search).get('view');
    if (v === 'equipos' || v === 'selecciones' || v === 'jugadores') {
      setViewMode(v);
    }
  }, [location.search]);

  /**
   * Carga los datos del año desde SQLite (`elo_jugadores` / `elo_historico`
   * vía el servicio, con fallback al JSON embebido si la DB está vacía).
   * La UI NO depende del scrape en vivo: año histórico = datos históricos.
   */
  const cargarHistorico = async (): Promise<void> => {
    setLoading(true);
    setLoadError(null);
    try {
      const r = await importarHistorialAnual(selectedYear).catch((e: unknown) => {
        console.warn('[EloFutbol] importación del historial falló, se lee lo que haya en SQLite', e);
        return null;
      });
      if (r) {
        console.log(
          `[EloFutbol] Historial ${selectedYear}: ${r.equipos} equipos, ${r.jugadores} jugadores, ${r.ligas} ligas`,
        );
      }
      setHistoricoEquipos(await getHistoricoEquipos(selectedYear));
    } catch (e) {
      setLoadError(
        e instanceof Error ? e.message : 'No se pudieron cargar los datos del año.',
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void cargarHistorico();
    // cargarHistorico depende de selectedYear; se re-ejecuta al cambiar el año.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedYear]);

  /**
   * Carga las 50 selecciones (import idempotente + lectura ordenada por
   * ELO). Independiente del histórico de clubes: no espera la importación
   * larga de jugadores para mostrar la lista.
   */
  const cargarSelecciones = async (): Promise<void> => {
    setSeleccionesLoading(true);
    try {
      await importarSelecciones().catch((e: unknown) => {
        console.warn('[EloFutbol] importación de selecciones falló, se lee el JSON/SQLite', e);
        return 0;
      });
      setSelecciones(await getSelecciones());
      // Torneos nacionales (emblemas por selección), mismo patrón idempotente.
      try {
        await importarTorneosNacionales().catch((e: unknown) => {
          console.warn('[EloFutbol] importación de torneos falló, se lee el JSON/SQLite', e);
          return 0;
        });
        const todos = await getTorneosNacionales();
        const mapa: Record<number, TorneoNacional[]> = {};
        todos.forEach((t) => {
          (mapa[t.seleccionId] ??= []).push(t);
        });
        Object.values(mapa).forEach((list) =>
          list.sort(
            (a, b) =>
              CATEGORIA_TORNEO_ORDER[a.categoria] - CATEGORIA_TORNEO_ORDER[b.categoria] ||
              a.nombre.localeCompare(b.nombre, 'es'),
          ),
        );
        setTorneosPorSeleccion(mapa);
      } catch (e) {
        console.warn('[EloFutbol] getTorneosNacionales falló', e);
      }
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

  useEffect(() => {
    void cargarSelecciones();
    // Solo al montar: las selecciones no dependen del año de clubes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Jugadores del año/posición elegidos (ELO global individual).
  useEffect(() => {
    if (viewMode !== 'jugadores') return;
    let alive = true;
    setJugadoresGlobalLoading(true);
    getJugadoresGlobal(jugadoresAnio, jugadoresPosicion)
      .then((list) => {
        if (alive) setJugadoresGlobal(list);
      })
      .catch(() => {
        if (alive) setJugadoresGlobal([]);
      })
      .finally(() => {
        if (alive) setJugadoresGlobalLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [viewMode, jugadoresAnio, jugadoresPosicion]);

  // Alineaciones por partido de la selección abierta en el detalle.
  useEffect(() => {
    if (!selectedSeleccion) {
      setAlineacionesMap({});
      return;
    }
    let alive = true;
    getAlineacionesPorSeleccion(selectedSeleccion.id)
      .then((map) => {
        if (alive) setAlineacionesMap(map);
      })
      .catch(() => {
        if (alive) setAlineacionesMap({});
      });
    return () => {
      alive = false;
    };
  }, [selectedSeleccion]);

  const filteredTeams = useMemo(() => {
    const query = teamSearch.trim().toLowerCase();
    const list =
      query.length === 0
        ? historicoEquipos
        : historicoEquipos.filter((t) => t.nombre.toLowerCase().includes(query));
    return [...list].sort((a, b) => b.elo - a.elo);
  }, [historicoEquipos, teamSearch]);

  const filteredSelecciones = useMemo(() => {
    const query = seleccionSearch.trim().toLowerCase();
    if (query.length === 0) return selecciones;
    return selecciones.filter(
      (s) =>
        s.nombre.toLowerCase().includes(query) ||
        s.confederacion.toLowerCase().includes(query),
    );
  }, [selecciones, seleccionSearch]);

  const handlePullRefresh = async (event: {
    detail: { complete: () => void };
  }) => {
    await Promise.all([cargarHistorico(), cargarSelecciones()]);
    event.detail.complete();
  };

  const handleRefreshButton = () => {
    void cargarHistorico();
    void cargarSelecciones();
  };

  /** Construye el Player de la ficha desde el registro unificado por id TM. */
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
    const escudoSel =
      selecciones.find((s) => s.id === j.seleccionId)?.escudo ?? '';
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
          // La ficha de selección manda: club = la selección, no el club de liga.
          club: j.seleccionNombre,
          clubLogoUrl: escudoSel,
        }
      : fallback;
    pushModal({
      kind: 'jugador',
      player,
      elo: Math.round(j.eloGlobal),
      flagUrl: urlBanderaSeleccion(u?.seleccionId ?? j.seleccionId),
    });
  };

  /** Tocar un jugador en la alineación abre su ficha por id (encima del partido). */
  const handlePlayerTap = async (j: JugadorPartido, lado: 'propia' | 'rival') => {
    if (!selectedPartido || !selectedSeleccion) return;
    const esPropia = lado === 'propia';
    const anio = Number(selectedPartido.fecha.slice(0, 4)) || 0;
    const u = j.tmId != null ? await getJugadorPorId(j.tmId) : null;
    const fallback: Player = {
      name: j.nombre,
      age: '',
      position: j.posicion ?? '',
      normalizedPosition: j.posicion ?? '',
      club: esPropia ? selectedSeleccion.nombre : selectedPartido.rival,
      clubUrl: `https://www.transfermarkt.com.ar/x/startseite/verein/${
        esPropia ? selectedSeleccion.id : selectedPartido.rivalId ?? ''
      }`,
      clubLogoUrl:
        (esPropia
          ? (escudoHistoricoRival(selectedSeleccion.id, anio) ??
            selecciones.find((s) => s.id === selectedSeleccion.id)?.escudo ??
            '')
          : (escudoPorPartido(selectedPartido) ?? '')) || '',
      nationality: esPropia ? selectedSeleccion.nombre : selectedPartido.rival,
      value: '',
      valueEur: null,
      photoUrl: j.foto ?? fotoJugador(j.tmId) ?? '',
      profileUrl:
        j.tmId != null ? `https://www.transfermarkt.com.ar/jugador/profil/spieler/${j.tmId}` : '',
    };
    const player = u
      ? {
          ...playerDesdeUnificado(u, fallback),
          // En contexto partido manda la selección del partido, no el club de liga.
          club: fallback.club,
          clubLogoUrl: fallback.clubLogoUrl,
        }
      : fallback;
    pushModal({
      kind: 'jugador',
      player,
      elo: 0,
      flagUrl: urlBanderaSeleccion(
        u?.seleccionId ?? (esPropia ? selectedSeleccion.id : selectedPartido.rivalId ?? null),
      ),
    });
  };

  const openSeleccion = (seleccion: SeleccionSummary) => {
    setExpandedTorneo(null);
    setPartidosVisible(15);
    // Selector de año de Partidos: arranca en el año más reciente con datos.
    const anioMasReciente = seleccion.partidos?.length
      ? Math.max(...seleccion.partidos.map((p) => Number(p.fecha.slice(0, 4)) || 0))
      : 0;
    setPartidoYear(anioMasReciente > 0 ? anioMasReciente : null);
    setSelectedSeleccion(seleccion);
  };

  const selectYear = (anio: number) => {
    setPartidoYear(anio);
    setPartidosVisible(15);
  };

  /** Único torneo con ranking de equipos cargado hoy: Liga Profesional (ARG1). */
  const torneoAbreEquipos = (torneo: TorneoNacional): boolean =>
    selectedSeleccion?.id === 3437 && torneo.categoria === 'primera';

  const handleTorneo = (torneo: TorneoNacional) => {
    if (torneoAbreEquipos(torneo)) {
      setSelectedSeleccion(null);
      navigate('/equipos?view=equipos');
      return;
    }
    setExpandedTorneo((prev) => (prev === torneo.tmId ? null : torneo.tmId));
  };

  const torneosSel = selectedSeleccion
    ? (torneosPorSeleccion[selectedSeleccion.id] ?? [])
    : [];

  // Datos derivados del detalle de la selección abierta (null = sin datos).
  const detallePlantilla = selectedSeleccion?.plantilla ?? null;
  const detalleLogros = selectedSeleccion?.logros ?? null;
  const mundialesGanados =
    detalleLogros == null
      ? null
      : detalleLogros
          .filter((l) => /mundo/i.test(l.torneo))
          .reduce((n, l) => n + l.cantidad, 0);
  const titulosTotales =
    detalleLogros == null ? null : detalleLogros.reduce((n, l) => n + l.cantidad, 0);

  // Estadísticas históricas (ELO calculado): campos directos o suma por año.
  const histData = selectedSeleccion?.eloPorAnio ?? [];
  const histStats =
    histData.length > 0
      ? {
          victorias:
            selectedSeleccion?.victorias ?? histData.reduce((n, y) => n + y.victorias, 0),
          empates: selectedSeleccion?.empates ?? histData.reduce((n, y) => n + y.empates, 0),
          derrotas:
            selectedSeleccion?.derrotas ?? histData.reduce((n, y) => n + y.derrotas, 0),
          pj: selectedSeleccion?.pj ?? histData.reduce((n, y) => n + y.pj, 0),
          gf: selectedSeleccion?.gf ?? histData.reduce((n, y) => n + y.gf, 0),
          gc: selectedSeleccion?.gc ?? histData.reduce((n, y) => n + y.gc, 0),
        }
      : null;

  const partidosDesc = selectedSeleccion?.partidos
    ? [...selectedSeleccion.partidos].reverse()
    : [];

  // Partidos agrupados por año (más reciente primero) con ELO de cierre.
  const gruposAnio: { anio: number; partidos: PartidoSeleccion[]; eloCierre?: number }[] =
    (() => {
      if (!selectedSeleccion?.partidos?.length) return [];
      const byYear = new Map<number, PartidoSeleccion[]>();
      partidosDesc.forEach((p) => {
        const y = Number(p.fecha.slice(0, 4));
        if (!byYear.has(y)) byYear.set(y, []);
        byYear.get(y)!.push(p);
      });
      const eloMap = new Map(histData.map((h) => [h.anio, h.elo]));
      return [...byYear.entries()]
        .sort((a, b) => b[0] - a[0])
        .map(([anio, partidos]) => ({ anio, partidos, eloCierre: eloMap.get(anio) }));
    })();

  const selectedGrupo =
    gruposAnio.find((g) => g.anio === partidoYear) ?? gruposAnio[0];
  const selectedYearIdx = selectedGrupo
    ? gruposAnio.findIndex((g) => g.anio === selectedGrupo.anio)
    : -1;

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

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar className="home-toolbar">
          <IonTitle>Elo Futbol</IonTitle>
          <IonButtons slot="end">
            <IonButton
              onClick={handleRefreshButton}
              disabled={loading || seleccionesLoading}
              aria-label="Recargar datos del año"
            >
              {loading || seleccionesLoading ? (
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

        {AVAILABLE_HISTORICAL_YEARS.length > 1 && (
          <div style={{ padding: '8px 16px 0', display: 'flex', justifyContent: 'flex-end' }}>
            <IonSelect
              className="home-select"
              value={selectedYear}
              onIonChange={(e) => setSelectedYear(Number(e.detail.value))}
              interface="popover"
              style={{ maxWidth: '100px' }}
              aria-label="Año"
            >
              {AVAILABLE_HISTORICAL_YEARS.map((y) => (
                <IonSelectOption key={y} value={y}>
                  Año {y}
                </IonSelectOption>
              ))}
            </IonSelect>
          </div>
        )}

        <div style={{ padding: '16px' }}>
          {loadError && (
            <div className="offline-banner" role="alert">
              {loadError}
            </div>
          )}

          {viewMode === 'selecciones' &&
            (selectedSeleccion ? (
              <div>
                <IonButton
                  fill="clear"
                  color="success"
                  onClick={() => setSelectedSeleccion(null)}
                  style={{ marginBottom: '8px' }}
                >
                  <IonIcon slot="start" icon={arrowBackOutline} />
                  Todas las selecciones
                </IonButton>
                <div className="player-card seleccion-detalle-card">
                  <SeleccionEscudo
                    seleccion={selectedSeleccion}
                    className="seleccion-detalle-escudo"
                  />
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
                  </div>
                  <div
                    className={`elo-text elo-text-big ${eloClass(selectedSeleccion.elo)}`}
                    title="ELO de la selección"
                  >
                    {Math.round(selectedSeleccion.elo)}
                    <span className="elo-text-label">ELO</span>
                  </div>
                </div>
                {histStats && (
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
                )}

                {gruposAnio.length > 0 && selectedGrupo && (
                  <>
                    <h3 className="detalle-section-title">Partidos</h3>
                    <div className="partidos-selector-row">
                      <IonButton
                        fill="clear"
                        color="success"
                        disabled={selectedYearIdx >= gruposAnio.length - 1}
                        onClick={() => selectYear(gruposAnio[selectedYearIdx + 1].anio)}
                        aria-label="Año anterior"
                      >
                        <IonIcon slot="icon-only" icon={chevronBackOutline} />
                      </IonButton>
                      <IonSelect
                        className="home-select partidos-year-select"
                        value={selectedGrupo.anio}
                        onIonChange={(e) => selectYear(Number(e.detail.value))}
                        interface="popover"
                        aria-label="Año"
                      >
                        {gruposAnio.map((g) => (
                          <IonSelectOption key={g.anio} value={g.anio}>
                            {g.anio}
                          </IonSelectOption>
                        ))}
                      </IonSelect>
                      <IonButton
                        fill="clear"
                        color="success"
                        disabled={selectedYearIdx <= 0}
                        onClick={() => selectYear(gruposAnio[selectedYearIdx - 1].anio)}
                        aria-label="Año siguiente"
                      >
                        <IonIcon slot="icon-only" icon={chevronForwardOutline} />
                      </IonButton>
                    </div>
                    <p className="partidos-resumen">
                      {selectedGrupo.anio} · {selectedGrupo.partidos.length} partidos
                      {selectedGrupo.eloCierre != null
                        ? ` · ELO al cierre ${selectedGrupo.eloCierre}`
                        : ''}
                    </p>
                    <div>
                      {selectedGrupo.partidos.slice(0, partidosVisible).map((p, i) => (
                        <PartidoRow
                          key={`${p.fecha}-${p.rival}-${p.gf}-${p.gc}-${i}`}
                          partido={p}
                          escudoUrl={escudoPorPartido(p)}
                          alineacion={alineacionesMap[`${p.fecha}|${p.rival}`] ?? null}
                          onOpenPartido={(partido) => pushModal({ kind: 'partido', partido })}
                        />
                      ))}
                      {partidosVisible < selectedGrupo.partidos.length && (
                        <div style={{ textAlign: 'center', padding: '8px 0 4px' }}>
                          <IonButton
                            color="success"
                            fill="outline"
                            onClick={() => setPartidosVisible((c) => c + 15)}
                          >
                            Mostrar más ({Math.min(partidosVisible, selectedGrupo.partidos.length)}{' '}
                            de {selectedGrupo.partidos.length})
                          </IonButton>
                        </div>
                      )}
                    </div>
                  </>
                )}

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

                <h3 className="detalle-section-title">Torneos</h3>
                {torneosSel.length > 0 ? (
                  <div>
                    {torneosSel.map((t) => (
                      <TorneoCard
                        key={t.tmId}
                        torneo={t}
                        abreEquipos={torneoAbreEquipos(t)}
                        expanded={expandedTorneo === t.tmId}
                        onToggle={handleTorneo}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="sin-datos">Sin ligas cargadas todavía.</p>
                )}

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
            ) : (
              <div>
                <div style={{ marginBottom: '12px', fontSize: '13px', color: '#C8E6C9' }}>
                  {filteredSelecciones.length} selecciones
                </div>

                <div style={{ color: '#B9D8BC', fontSize: '12px', marginBottom: '4px' }}>
                  Buscar
                </div>
                <input
                  className="home-native-input"
                  type="search"
                  placeholder="Selección o confederación"
                  value={seleccionSearch}
                  onChange={(e) => setSeleccionSearch(e.target.value)}
                />

                {seleccionesLoading && selecciones.length === 0 ? (
                  <p style={{ textAlign: 'center', color: '#B9D8BC', padding: '32px 16px' }}>
                    Cargando selecciones…
                  </p>
                ) : selecciones.length === 0 ? (
                  <p style={{ textAlign: 'center', color: '#B9D8BC', padding: '24px' }}>
                    Sin selecciones cargadas todavía.
                  </p>
                ) : filteredSelecciones.length === 0 ? (
                  <p style={{ textAlign: 'center', color: '#B9D8BC', padding: '24px' }}>
                    Sin selecciones con ese nombre.
                  </p>
                ) : (
                  <IonList lines="none" style={{ background: 'transparent', marginTop: '12px' }}>
                    {filteredSelecciones.map((s) => (
                      <SeleccionRow key={s.id} seleccion={s} onOpen={openSeleccion} />
                    ))}
                  </IonList>
                )}
              </div>
            ))}

          {viewMode === 'jugadores' && (
            <div>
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
                  label="Año"
                  labelPlacement="stacked"
                  value={jugadoresAnio}
                  onIonChange={(e) => {
                    const anio = Number(e.detail.value);
                    setJugadoresAnio(anio);
                    setAnioBaseDatosActual(anio);
                  }}
                  interface="popover"
                >
                  {aniosJugadores.map((a) => (
                    <IonSelectOption key={a} value={a}>
                      {a}
                    </IonSelectOption>
                  ))}
                </IonSelect>

                <IonSelect
                  className="home-select"
                  label="Posición"
                  labelPlacement="stacked"
                  value={jugadoresPosicion}
                  onIonChange={(e) => setJugadoresPosicion(e.detail.value ?? POSICIONES_JUGADOR[0])}
                  interface="popover"
                >
                  {POSICIONES_JUGADOR.map((p) => (
                    <IonSelectOption key={p} value={p}>
                      {p}
                    </IonSelectOption>
                  ))}
                </IonSelect>
              </div>

              <div style={{ marginBottom: '12px', fontSize: '13px', color: '#C8E6C9' }}>
                {jugadoresGlobal.length} jugadores · {jugadoresPosicion} · {jugadoresAnio}
              </div>

              {jugadoresGlobalLoading ? (
                <p style={{ textAlign: 'center', color: '#B9D8BC', padding: '24px' }}>
                  Cargando jugadores…
                </p>
              ) : jugadoresGlobal.length === 0 ? (
                <div className="sin-datos-box">
                  <IonIcon icon={personOutline} className="sin-datos-icon" />
                  <p className="sin-datos">Sin datos de jugadores para este año</p>
                  <p className="sin-datos">
                    Todavía no hay alineaciones cargadas para {jugadoresPosicion} en{' '}
                    {jugadoresAnio}.
                  </p>
                </div>
              ) : (
                <IonList lines="none" style={{ background: 'transparent' }}>
                  {jugadoresGlobal.map((j, index) => (
                    <JugadorGlobalRow
                      key={`${j.seleccionId ?? 's'}-${j.tmId ?? j.nombre}`}
                      jugador={j}
                      rank={index + 1}
                      escudoUrl={
                        selecciones.find((s) => s.id === j.seleccionId)?.escudo ?? null
                      }
                      banderaUrl={urlBanderaSeleccion(j.seleccionId)}
                      onOpen={openJugadorGlobal}
                    />
                  ))}
                </IonList>
              )}
            </div>
          )}

          {viewMode === 'equipos' && (
            <div>
              <div style={{ marginBottom: '12px', fontSize: '13px', color: '#C8E6C9' }}>
                {teamSearch.trim()
                  ? `Mostrando ${filteredTeams.length} de ${historicoEquipos.length} equipos`
                  : `${historicoEquipos.length} equipos`}{' '}
                · {selectedYear}
              </div>

              <div style={{ color: '#B9D8BC', fontSize: '12px', marginBottom: '4px' }}>Buscar</div>
              <input
                className="home-native-input"
                type="search"
                placeholder="Equipo"
                value={teamSearch}
                onChange={(e) => setTeamSearch(e.target.value)}
              />

              {loading && historicoEquipos.length === 0 ? (
                <p style={{ textAlign: 'center', color: '#B9D8BC', padding: '32px 16px' }}>
                  Cargando equipos…
                </p>
              ) : historicoEquipos.length === 0 ? (
                <p style={{ textAlign: 'center', color: '#B9D8BC', padding: '24px' }}>
                  Sin equipos de {selectedYear} todavía.
                </p>
              ) : filteredTeams.length === 0 ? (
                <p style={{ textAlign: 'center', color: '#B9D8BC', padding: '24px' }}>
                  Sin equipos con ese nombre.
                </p>
              ) : (
                <IonList lines="none" style={{ background: 'transparent', marginTop: '12px' }}>
                  {filteredTeams.map((equipo, index) => (
                    <TeamRow key={equipo.id} equipo={equipo} rank={index + 1} />
                  ))}
                </IonList>
              )}
            </div>
          )}
        </div>

      </IonContent>
        {topModal?.kind === 'partido' && (
          <MatchDetailModal
            partido={topModal.partido}
            alineacion={
              alineacionesMap[`${topModal.partido.fecha}|${topModal.partido.rival}`] ?? null
            }
            seleccionNombre={selectedSeleccion?.nombre ?? ''}
            escudoPropiaUrl={
              selectedSeleccion
                ? escudoHistoricoRival(
                    selectedSeleccion.id,
                    Number(topModal.partido.fecha.slice(0, 4)),
                  ) ?? selecciones.find((s) => s.id === selectedSeleccion.id)?.escudo ?? null
                : null
            }
            escudoRivalUrl={escudoPorPartido(topModal.partido)}
            banderaPropiaUrl={urlBanderaSeleccion(selectedSeleccion?.id ?? null)}
            banderaRivalUrl={urlBanderaSeleccion(topModal.partido.rivalId ?? null)}
            onClose={() => popModal()}
            onPlayerTap={handlePlayerTap}
          />
        )}
        {topModal?.kind === 'jugador' && (
          <PlayerDetail
            player={topModal.player}
            elo={topModal.elo}
            flagUrl={topModal.flagUrl ?? null}
            isOpen
            onClose={() => popModal()}
          />
        )}
    </IonPage>
  );
};

export default Home;
