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
import { arrowBackOutline, refreshOutline } from 'ionicons/icons';
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import {
  AVAILABLE_HISTORICAL_YEARS,
  getHistoricoEquipos,
  getHistoricoJugadores,
  getLigasHistorico,
  getSelecciones,
  importarHistorialAnual,
  importarSelecciones,
  type HistoricoJugador,
  type HistoricoLiga,
  type SeleccionSummary,
  type TeamSummary,
} from '../services/elo.service';
import PlayerDetail from './PlayerDetail';
import type { Player } from '../types/transfermarkt';

import './Home.css';

type SortKey = 'elo' | 'value' | 'name';
type ViewMode = 'selecciones' | 'equipos' | 'jugadores';

/** Cuántos jugadores se renderizan por vez (el filtro sigue sobre los 500). */
const PAGE_SIZE = 100;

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

/**
 * Adapta un jugador histórico (SQLite/JSON) al tipo `Player` que usa el
 * detalle. El histórico no trae foto ni edad: quedan vacíos y el detalle
 * muestra los fallbacks existentes ("Edad s/d", avatar con iniciales).
 */
function toPlayer(j: HistoricoJugador): Player {
  return {
    name: j.nombre,
    age: '',
    position: j.posicion,
    normalizedPosition: j.posicion,
    club: j.club,
    clubUrl: j.clubId
      ? `https://www.transfermarkt.com.ar/club/startseite/verein/${j.clubId}`
      : '',
    clubLogoUrl: j.escudoUrl,
    nationality: 'Argentina',
    value: j.valorTexto,
    valueEur: j.valor > 0 ? j.valor : null,
    photoUrl: '',
    profileUrl:
      j.id > 0 ? `https://www.transfermarkt.com.ar/jugador/profil/spieler/${j.id}` : '',
  };
}

// --------------------------------------------------------------------
// Filas
// --------------------------------------------------------------------

const HistoricoPlayerRow: React.FC<{
  jugador: HistoricoJugador;
  rank: number;
  onOpen: (jugador: HistoricoJugador) => void;
}> = ({ jugador, rank, onOpen }) => {
  const [shieldError, setShieldError] = useState(false);

  useEffect(() => {
    setShieldError(false);
  }, [jugador.escudoUrl]);

  return (
    <IonItem
      className="player-card"
      lines="none"
      button
      detail={false}
      onClick={() => onOpen(jugador)}
    >
      <span className="rank-tag">#{rank}</span>
      <div slot="start" className="photo-wrap">
        <div className="avatar-initials" aria-hidden="true">
          {iniciales(jugador.nombre)}
        </div>
        {jugador.escudoUrl && !shieldError && (
          <img
            className="club-shield-badge"
            src={jugador.escudoUrl}
            alt=""
            loading="lazy"
            onError={() => setShieldError(true)}
          />
        )}
      </div>

      <IonLabel>
        <h2 style={{ color: '#F5FBF5', fontWeight: 700, fontSize: '17px' }}>{jugador.nombre}</h2>
        <p style={{ color: '#B9D8BC' }}>{jugador.posicion || 'Posición s/d'}</p>
        <p style={{ color: '#B9D8BC' }}>
          {jugador.club || 'Club s/d'}
          {jugador.valorTexto ? ` • ${jugador.valorTexto}` : ''}
        </p>
      </IonLabel>

      <div slot="end">
        <div className={`elo-badge ${eloClass(jugador.elo)}`} title="ELO histórico del jugador">
          <span className="elo-value">{Math.round(jugador.elo)}</span>
          <span className="elo-label">ELO</span>
        </div>
      </div>
    </IonItem>
  );
};

const TeamRow: React.FC<{ equipo: TeamSummary; rank: number }> = ({ equipo, rank }) => {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [equipo.escudo]);

  return (
    <IonItem className="player-card team-card" lines="none">
      <span className="rank-tag">#{rank}</span>
      <div slot="start" className="team-shield-wrap">
        {equipo.escudo && !imgError ? (
          <img
            className="team-shield"
            src={equipo.escudo}
            alt=""
            loading="lazy"
            onError={() => setImgError(true)}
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
  /** En el detalle se pide la variante grande y se cae a la chica. */
  large?: boolean;
}> = ({ seleccion, className, large }) => {
  const [srcIndex, setSrcIndex] = useState(0);

  useEffect(() => {
    setSrcIndex(0);
  }, [seleccion.escudo, large]);

  const sources = large
    ? [seleccion.escudo.replace('/wappen/small/', '/wappen/big/'), seleccion.escudo]
    : [seleccion.escudo];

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
    <div slot="start" className="team-shield-wrap">
      <SeleccionEscudo seleccion={seleccion} />
    </div>

    <IonLabel>
      <h2 style={{ color: '#F5FBF5', fontWeight: 700, fontSize: '17px' }}>{seleccion.nombre}</h2>
      <p style={{ color: '#B9D8BC' }}>
        {seleccion.confederacion || 'Confederación s/d'}
        {seleccion.rankingFifa != null ? ` · Ranking FIFA #${seleccion.rankingFifa}` : ''}
      </p>
    </IonLabel>

    <div slot="end">
      <div className={`elo-badge ${eloClass(seleccion.elo)}`} title="ELO de la selección">
        <span className="elo-value">{Math.round(seleccion.elo)}</span>
        <span className="elo-label">ELO</span>
      </div>
    </div>
  </IonItem>
);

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

  const [historicoJugadores, setHistoricoJugadores] = useState<HistoricoJugador[]>([]);
  const [historicoEquipos, setHistoricoEquipos] = useState<TeamSummary[]>([]);
  const [historicoLigas, setHistoricoLigas] = useState<HistoricoLiga[]>([]);
  const [expandedLigas, setExpandedLigas] = useState<Set<string>>(new Set());

  const [selecciones, setSelecciones] = useState<SeleccionSummary[]>([]);
  const [seleccionesLoading, setSeleccionesLoading] = useState(true);
  const [seleccionSearch, setSeleccionSearch] = useState('');
  const [selectedSeleccion, setSelectedSeleccion] = useState<SeleccionSummary | null>(null);

  const [search, setSearch] = useState('');
  const [teamSearch, setTeamSearch] = useState('');
  const [positionFilter, setPositionFilter] = useState('');
  const [teamFilter, setTeamFilter] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('elo');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const [selected, setSelected] = useState<{ player: Player; elo: number } | null>(null);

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
      // allSettled: que una consulta falle no debe vaciar las demás vistas.
      const [jugR, eqR, ligasR] = await Promise.allSettled([
        getHistoricoJugadores(selectedYear),
        getHistoricoEquipos(selectedYear),
        getLigasHistorico(selectedYear),
      ]);
      if (jugR.status === 'fulfilled') setHistoricoJugadores(jugR.value);
      else console.warn('[EloFutbol] getHistoricoJugadores falló', jugR.reason);
      if (eqR.status === 'fulfilled') setHistoricoEquipos(eqR.value);
      else console.warn('[EloFutbol] getHistoricoEquipos falló', eqR.reason);
      if (ligasR.status === 'fulfilled') setHistoricoLigas(ligasR.value);
      else console.warn('[EloFutbol] getLigasHistorico falló', ligasR.reason);
      if (jugR.status === 'rejected' && eqR.status === 'rejected') {
        throw jugR.reason;
      }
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

  // Al cambiar filtros/vista, volver a mostrar desde la primera página.
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [search, positionFilter, teamFilter, sortBy, viewMode]);

  const positionOptions = useMemo(() => {
    const set = new Set<string>();
    historicoJugadores.forEach((j) => {
      if (j.posicion) set.add(j.posicion);
    });
    return [...set].sort((a, b) => a.localeCompare(b, 'es'));
  }, [historicoJugadores]);

  const clubOptions = useMemo(() => {
    const set = new Set<string>();
    historicoJugadores.forEach((j) => {
      if (j.club) set.add(j.club);
    });
    return [...set].sort((a, b) => a.localeCompare(b, 'es'));
  }, [historicoJugadores]);

  const filteredPlayers = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = historicoJugadores.filter((j) => {
      const matchesSearch =
        query.length === 0 ||
        j.nombre.toLowerCase().includes(query) ||
        j.club.toLowerCase().includes(query) ||
        j.posicion.toLowerCase().includes(query);
      const matchesPosition = positionFilter === '' || j.posicion === positionFilter;
      const matchesTeam = teamFilter === '' || j.club === teamFilter;
      return matchesSearch && matchesPosition && matchesTeam;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'value') {
        return b.valor - a.valor || b.elo - a.elo;
      }
      if (sortBy === 'name') {
        return a.nombre.localeCompare(b.nombre, 'es');
      }
      return (
        b.elo - a.elo || b.valor - a.valor || a.nombre.localeCompare(b.nombre, 'es')
      );
    });
  }, [historicoJugadores, search, positionFilter, teamFilter, sortBy]);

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

  const visiblePlayers = filteredPlayers.slice(0, visibleCount);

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

  const limpiarFiltrosJugadores = () => {
    setSearch('');
    setPositionFilter('');
    setTeamFilter('');
    setSortBy('elo');
  };

  const openPlayer = (jugador: HistoricoJugador) => {
    setSelected({ player: toPlayer(jugador), elo: Math.round(jugador.elo) });
  };

  const toggleLiga = (nombre: string) => {
    setExpandedLigas((prev) => {
      const next = new Set(prev);
      if (next.has(nombre)) next.delete(nombre);
      else next.add(nombre);
      return next;
    });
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
                    large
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
                    className={`elo-badge ${eloClass(selectedSeleccion.elo)}`}
                    title="ELO de la selección"
                  >
                    <span className="elo-value">{Math.round(selectedSeleccion.elo)}</span>
                    <span className="elo-label">ELO</span>
                  </div>
                </div>
                <h3 style={{ color: '#EAF7EA', marginTop: '16px' }}>Ligas del país</h3>
                {selectedSeleccion.nombre === 'Argentina' ? (
                  <>
              {historicoLigas.length === 0 ? (
                <p style={{ color: '#B9D8BC', padding: '8px 4px' }}>
                  {loading ? 'Cargando ligas…' : 'Sin ligas cargadas todavía.'}
                </p>
              ) : (
                historicoLigas.map((liga) => {
                  const equiposLiga =
                    liga.nombre === 'Liga Profesional' ? historicoEquipos : [];
                  const expanded = expandedLigas.has(liga.nombre);
                  return (
                    <div
                      key={liga.nombre}
                      className="player-card"
                      style={{ padding: '12px 16px', marginBottom: '8px' }}
                    >
                      <div
                        role="button"
                        tabIndex={0}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          cursor: 'pointer',
                        }}
                        onClick={() => toggleLiga(liga.nombre)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') toggleLiga(liga.nombre);
                        }}
                      >
                        <span style={{ color: '#EAF7EA', fontWeight: 600 }}>{liga.nombre}</span>
                        <span style={{ color: '#B9D8BC' }}>{expanded ? '▾' : '▸'}</span>
                      </div>
                      {expanded && (
                        <div
                          style={{
                            marginTop: '8px',
                            paddingLeft: '12px',
                            borderLeft: '2px solid rgba(129,199,132,0.4)',
                          }}
                        >
                          {liga.torneos.map((t) => (
                            <div key={t} style={{ color: '#B9D8BC', padding: '4px 0' }}>
                              {t}
                            </div>
                          ))}
                          {equiposLiga.map((eq) => (
                            <div
                              key={eq.id}
                              role="button"
                              tabIndex={0}
                              className="liga-equipo-row"
                              onClick={() => navigate('/?view=equipos')}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  navigate('/?view=equipos');
                                }
                              }}
                            >
                              {eq.escudo && <img src={eq.escudo} alt="" loading="lazy" />}
                              <span style={{ flex: 1 }}>{eq.nombre}</span>
                              <span style={{ color: '#EAF7EA', fontWeight: 600 }}>
                                ELO {Math.round(eq.elo)}
                              </span>
                            </div>
                          ))}
                          {liga.torneos.length === 0 && equiposLiga.length === 0 && (
                            <div style={{ color: '#B9D8BC', padding: '4px 0' }}>
                              Sin equipos cargados todavía para esta liga.
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
                  </>
                ) : (
                  <p style={{ color: '#B9D8BC', padding: '8px 4px' }}>
                    Sin ligas cargadas todavía.
                  </p>
                )}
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
                      <SeleccionRow key={s.id} seleccion={s} onOpen={setSelectedSeleccion} />
                    ))}
                  </IonList>
                )}
              </div>
            ))}

          {viewMode === 'jugadores' && (
            <div>
              <div style={{ marginBottom: '12px', fontSize: '13px', color: '#C8E6C9' }}>
                Mostrando {filteredPlayers.length} de {historicoJugadores.length} jugadores ·{' '}
                {selectedYear}
              </div>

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
                  onIonChange={(e) => setPositionFilter(e.detail.value ?? '')}
                  interface="popover"
                >
                  <IonSelectOption value="">Todas las posiciones</IonSelectOption>
                  {positionOptions.map((p) => (
                    <IonSelectOption key={p} value={p}>
                      {p}
                    </IonSelectOption>
                  ))}
                </IonSelect>

                <IonSelect
                  className="home-select"
                  label="Equipo"
                  labelPlacement="stacked"
                  value={teamFilter}
                  onIonChange={(e) => setTeamFilter(e.detail.value ?? '')}
                  interface="popover"
                >
                  <IonSelectOption value="">Todos los clubes</IonSelectOption>
                  {clubOptions.map((c) => (
                    <IonSelectOption key={c} value={c}>
                      {c}
                    </IonSelectOption>
                  ))}
                </IonSelect>

                <IonSelect
                  className="home-select"
                  label="Ordenar por"
                  labelPlacement="stacked"
                  value={sortBy}
                  onIonChange={(e) => setSortBy((e.detail.value as SortKey) ?? 'elo')}
                  interface="popover"
                  style={{ gridColumn: '1 / -1' }}
                >
                  <IonSelectOption value="elo">ELO (mayor primero)</IonSelectOption>
                  <IonSelectOption value="value">Valor de mercado</IonSelectOption>
                  <IonSelectOption value="name">Nombre</IonSelectOption>
                </IonSelect>
              </div>

              {loading && historicoJugadores.length === 0 ? (
                <div style={{ padding: '8px 0' }} aria-busy="true">
                  <div style={{ textAlign: 'center', padding: '8px 0 16px', color: '#B9D8BC' }}>
                    Cargando jugadores…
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
              ) : historicoJugadores.length === 0 ? (
                <p style={{ textAlign: 'center', color: '#B9D8BC', padding: '24px' }}>
                  Sin datos de {selectedYear} todavía.
                </p>
              ) : filteredPlayers.length === 0 ? (
                <div style={{ textAlign: 'center', color: '#B9D8BC', padding: '24px' }}>
                  <p>Sin resultados para esos filtros.</p>
                  <IonButton color="success" onClick={limpiarFiltrosJugadores}>
                    Limpiar filtros
                  </IonButton>
                </div>
              ) : (
                <>
                  <IonList lines="none" style={{ background: 'transparent' }}>
                    {visiblePlayers.map((jugador, index) => (
                      <HistoricoPlayerRow
                        key={`${jugador.id}-${jugador.nombre}`}
                        jugador={jugador}
                        rank={index + 1}
                        onOpen={openPlayer}
                      />
                    ))}
                  </IonList>
                  {visiblePlayers.length < filteredPlayers.length && (
                    <div style={{ textAlign: 'center', padding: '8px 0 16px' }}>
                      <IonButton
                        color="success"
                        fill="outline"
                        onClick={() =>
                          setVisibleCount((c) => c + PAGE_SIZE)
                        }
                      >
                        Mostrar más ({visiblePlayers.length} de {filteredPlayers.length})
                      </IonButton>
                    </div>
                  )}
                </>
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

        <PlayerDetail
          player={selected?.player ?? null}
          elo={selected?.elo ?? 0}
          isOpen={selected !== null}
          onClose={() => setSelected(null)}
        />
      </IonContent>
    </IonPage>
  );
};

export default Home;
