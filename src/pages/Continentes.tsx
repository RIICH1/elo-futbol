import {
  IonButton,
  IonContent,
  IonHeader,
  IonIcon,
  IonPage,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import { chevronBackOutline, chevronForwardOutline, earthOutline, trophyOutline } from 'ionicons/icons';
import { App as CapacitorApp } from '@capacitor/app';
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import {
  enriquecerPartidoGlobal,
  esTorneoDeCompeticion,
  getContinentes,
  getTodosLosPartidosBaseDatos,
  urlBanderaSeleccion,
  type ContinenteResumen,
  type PartidoGlobal,
  type TorneoContinental,
} from '../services/elo.service';
import {
  alineacionDe,
  escudoDeSeleccion,
  MatchScreen,
  PartidoGlobalRow,
  partidoSeleccionDe,
} from '../components/MatchScreen';

import './ContinentesLigas.css';

function ocultarImg(e: React.SyntheticEvent<HTMLImageElement>) {
  e.currentTarget.style.display = 'none';
}

function eloClass(elo: number): string {
  return elo > 0 ? 'positive' : elo < 0 ? 'negative' : 'neutral';
}

/**
 * Logo oficial transparente sobre el tema oscuro, sin caja. Los de una sola
 * tinta oscura se muestran en blanco puro (filtro monocromo). Fallback a
 * ícono si no hay URL verificada o si la imagen falla.
 */
const LogoConFallback: React.FC<{ url: string | null; icono: string; monocromo?: boolean }> = ({
  url,
  icono,
  monocromo,
}) => {
  const [error, setError] = useState(false);
  if (!url || error) {
    return <IonIcon className="ct-icono" icon={icono} aria-hidden="true" />;
  }
  return (
    <img
      className={`ct-logo${monocromo ? ' ct-logo-mono' : ''}`}
      src={url}
      alt=""
      loading="lazy"
      onError={() => setError(true)}
    />
  );
};

type NivelContinente =
  | { kind: 'root' }
  | { kind: 'continente'; continente: ContinenteResumen }
  | { kind: 'competicion'; continente: ContinenteResumen; torneo: TorneoContinental }
  | { kind: 'edicion'; continente: ContinenteResumen; torneo: TorneoContinental; anio: number }
  | { kind: 'partido'; partido: PartidoGlobal & { anio: number } };

/**
 * Pestaña Continente (Esqueleto Modal §4): un toque por nivel, sin filtros.
 * Las competiciones mundiales/intercontinentales NO viven acá: van en Mundo.
 */
const Continentes: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [stack, setStack] = useState<NivelContinente[]>([{ kind: 'root' }]);
  const top = stack[stack.length - 1];
  const [continentes, setContinentes] = useState<ContinenteResumen[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;
    getContinentes()
      .then((lista) => {
        if (!cancelado) setContinentes(lista);
      })
      .catch((e: unknown) => {
        if (!cancelado) {
          setError(e instanceof Error ? e.message : 'No se pudieron cargar los continentes.');
        }
      });
    return () => {
      cancelado = true;
    };
  }, []);

  const confPorId = useMemo(() => {
    const mapa = new Map<number, string>();
    for (const c of continentes ?? []) {
      for (const s of c.selecciones) mapa.set(s.id, c.confederacion);
    }
    return mapa;
  }, [continentes]);

  const partidosEnriquecidos = useMemo(
    () =>
      getTodosLosPartidosBaseDatos().map((p) => enriquecerPartidoGlobal(p, confPorId)),
    [confPorId],
  );

  const partidosDeCompeticion = (continente: ContinenteResumen, torneo: TorneoContinental) =>
    partidosEnriquecidos.filter(
      (p) =>
        p.scope === 'continental' &&
        p.continent === continente.confederacion &&
        esTorneoDeCompeticion(p.torneo, torneo.nombre),
    );

  const edicionesDe = (continente: ContinenteResumen, torneo: TorneoContinental) => {
    const porAnio = new Map<number, number>();
    for (const p of partidosDeCompeticion(continente, torneo)) {
      porAnio.set(p.anio, (porAnio.get(p.anio) ?? 0) + 1);
    }
    return [...porAnio.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([anio, cantidad]) => ({ anio, cantidad }));
  };

  const partidosDeEdicion = (continente: ContinenteResumen, torneo: TorneoContinental, anio: number) =>
    partidosDeCompeticion(continente, torneo)
      .filter((p) => p.anio === anio)
      .sort((a, b) => a.fecha.localeCompare(b.fecha));

  const push = (nivel: NivelContinente) => setStack((prev) => [...prev, nivel]);
  const pop = () => setStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));

  // Botón atrás de Android: un nivel afuera. En el partido manda MatchScreen.
  useEffect(() => {
    if (location.pathname !== '/continente' || stack.length <= 1 || top.kind === 'partido') return;
    let handle: { remove: () => void } | null = null;
    let cancelled = false;
    void CapacitorApp.addListener('backButton', () => {
      setStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
    }).then((h) => {
      if (cancelled) h.remove();
      else handle = h;
    });
    return () => {
      cancelled = true;
      handle?.remove();
    };
  }, [location.pathname, stack, top.kind]);

  const titulo =
    top.kind === 'root'
      ? 'Continente'
      : top.kind === 'continente'
        ? top.continente.nombre
        : top.kind === 'competicion'
          ? top.torneo.nombre
          : top.kind === 'edicion'
            ? `${top.torneo.nombre} · ${top.anio}`
            : 'Partido';

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar className="ct-toolbar">
          <IonTitle>{titulo}</IonTitle>
        </IonToolbar>
      </IonHeader>

      <IonContent className="ct-content">
        <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {error ? (
            <div className="ct-card">
              <p className="ct-text" style={{ margin: 0 }}>
                Error: {error}
              </p>
            </div>
          ) : continentes === null ? (
            <div className="ct-card" aria-busy="true">
              <p className="ct-text" style={{ margin: 0 }}>
                Cargando continentes…
              </p>
            </div>
          ) : top.kind === 'root' ? (
            <div className="ct-card">
              {continentes.map((c) => (
                <div
                  key={c.confederacion}
                  className="ct-row ct-row-tap"
                  role="button"
                  tabIndex={0}
                  onClick={() => push({ kind: 'continente', continente: c })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') push({ kind: 'continente', continente: c });
                  }}
                >
                  <LogoConFallback url={c.escudo} icono={earthOutline} monocromo={c.escudoMonocromo} />
                  <div className="ct-main">
                    <b>{c.nombre}</b>
                  </div>
                  <span className={`ct-elo ${eloClass(c.elo)}`}>
                    {c.elo}
                    <span className="ct-elo-label">ELO cont.</span>
                  </span>
                  <IonIcon icon={chevronForwardOutline} aria-hidden="true" />
                </div>
              ))}
            </div>
          ) : top.kind === 'continente' ? (
            <>
              <div className="ct-card">
                <IonButton
                  className="ct-back"
                  color="success"
                  fill="outline"
                  size="small"
                  onClick={pop}
                >
                  <IonIcon icon={chevronBackOutline} slot="start" />
                  Continente
                </IonButton>
                <div className="ct-row" style={{ borderBottom: 0, paddingBottom: 2 }}>
                  <LogoConFallback
                    url={top.continente.escudo}
                    icono={earthOutline}
                    monocromo={top.continente.escudoMonocromo}
                  />
                  <div className="ct-main">
                    <b>{top.continente.nombre}</b>
                  </div>
                  <span className={`ct-elo ${eloClass(top.continente.elo)}`}>
                    {top.continente.elo}
                    <span className="ct-elo-label">ELO cont.</span>
                  </span>
                </div>
              </div>

              {top.continente.selecciones.length > 0 && (
                <div className="ct-card">
                  <div className="ct-card-title">Mejor equipo</div>
                  {(() => {
                    const mejor = top.continente.selecciones[0];
                    return (
                      <div className="ct-row" style={{ borderBottom: 0 }}>
                        {mejor.escudo ? (
                          <img
                            className="ct-escudo"
                            src={mejor.escudo}
                            alt=""
                            loading="lazy"
                            onError={ocultarImg}
                          />
                        ) : null}
                        <div className="ct-main">
                          <b>{mejor.nombre}</b>
                          <span className="ct-sub">
                            {mejor.pj != null ? `${mejor.pj} PJ · ` : ''}
                            {mejor.victorias != null
                              ? `V${mejor.victorias} E${mejor.empates ?? 0} D${mejor.derrotas ?? 0}`
                              : 'Sin historial cargado'}
                          </span>
                        </div>
                        <span className={`ct-elo ${eloClass(mejor.elo)}`}>
                          {mejor.elo}
                          <span className="ct-elo-label">ELO</span>
                        </span>
                      </div>
                    );
                  })()}
                </div>
              )}

              <div className="ct-card">
                <div className="ct-card-title">Competiciones</div>
                {top.continente.torneosContinentales.length > 0 ? (
                  top.continente.torneosContinentales.map((t) => (
                    <div
                      key={t.nombre}
                      className="ct-row ct-row-tap"
                      role="button"
                      tabIndex={0}
                      onClick={() => push({ kind: 'competicion', continente: top.continente, torneo: t })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          push({ kind: 'competicion', continente: top.continente, torneo: t });
                        }
                      }}
                    >
                      <LogoConFallback url={t.logo} icono={trophyOutline} monocromo={t.monocromo} />
                      <div className="ct-main">
                        <b>{t.nombre}</b>
                        <span className="ct-sub">
                          {t.tipo === 'selecciones' ? 'Selecciones' : 'Clubes'}
                        </span>
                      </div>
                      <IonIcon icon={chevronForwardOutline} aria-hidden="true" />
                    </div>
                  ))
                ) : (
                  <p className="ct-text" style={{ margin: 0 }}>
                    Sin competiciones cargadas todavía.
                  </p>
                )}
              </div>

              <div className="ct-card">
                <div className="ct-card-title">Selecciones</div>
                {top.continente.selecciones.length > 0 ? (
                  top.continente.selecciones.map((s) => (
                    <div
                      key={s.id}
                      className="ct-row ct-row-tap"
                      role="button"
                      tabIndex={0}
                      onClick={() => navigate('/selecciones')}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') navigate('/selecciones');
                      }}
                    >
                      {s.escudo ? (
                        <img
                          className="ct-escudo"
                          src={s.escudo}
                          alt=""
                          loading="lazy"
                          onError={ocultarImg}
                        />
                      ) : null}
                      <div className="ct-main">
                        <b>{s.nombre}</b>
                        <span className="ct-sub">
                          {s.pj != null ? `${s.pj} PJ · ` : ''}
                          {s.victorias != null
                            ? `V${s.victorias} E${s.empates ?? 0} D${s.derrotas ?? 0}`
                            : 'Sin historial cargado'}
                        </span>
                      </div>
                      <span className={`ct-elo ${eloClass(s.elo)}`}>
                        {s.elo}
                        <span className="ct-elo-label">ELO</span>
                      </span>
                      <IonIcon icon={chevronForwardOutline} aria-hidden="true" />
                    </div>
                  ))
                ) : (
                  <p className="ct-text" style={{ margin: 0 }}>
                    Sin selecciones cargadas todavía.
                  </p>
                )}
              </div>
            </>
          ) : top.kind === 'competicion' ? (
            <>
              <div className="ct-card">
                <IonButton
                  className="ct-back"
                  color="success"
                  fill="outline"
                  size="small"
                  onClick={pop}
                >
                  <IonIcon icon={chevronBackOutline} slot="start" />
                  {top.continente.nombre}
                </IonButton>
                <div className="ct-row" style={{ borderBottom: 0, paddingBottom: 2 }}>
                  <LogoConFallback url={top.torneo.logo} icono={trophyOutline} monocromo={top.torneo.monocromo} />
                  <div className="ct-main">
                    <b>{top.torneo.nombre}</b>
                    <span className="ct-sub">
                      {top.torneo.tipo === 'selecciones' ? 'Competición de selecciones' : 'Competición de clubes'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="ct-card">
                <div className="ct-card-title">Ediciones</div>
                {edicionesDe(top.continente, top.torneo).length > 0 ? (
                  edicionesDe(top.continente, top.torneo).map((ed) => (
                    <div
                      key={ed.anio}
                      className="ct-row ct-row-tap"
                      role="button"
                      tabIndex={0}
                      onClick={() =>
                        push({ kind: 'edicion', continente: top.continente, torneo: top.torneo, anio: ed.anio })
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          push({ kind: 'edicion', continente: top.continente, torneo: top.torneo, anio: ed.anio });
                        }
                      }}
                    >
                      <div className="ct-main">
                        <b>{ed.anio}</b>
                        <span className="ct-sub">
                          {ed.cantidad} {ed.cantidad === 1 ? 'partido' : 'partidos'}
                        </span>
                      </div>
                      <IonIcon icon={chevronForwardOutline} aria-hidden="true" />
                    </div>
                  ))
                ) : (
                  <p className="ct-text" style={{ margin: 0 }}>
                    Sin datos cargados todavía.
                  </p>
                )}
              </div>
            </>
          ) : top.kind === 'edicion' ? (
            <>
              <div className="ct-card">
                <IonButton
                  className="ct-back"
                  color="success"
                  fill="outline"
                  size="small"
                  onClick={pop}
                >
                  <IonIcon icon={chevronBackOutline} slot="start" />
                  {top.torneo.nombre}
                </IonButton>
                <p className="ct-text" style={{ margin: 0 }}>
                  {top.anio} · {partidosDeEdicion(top.continente, top.torneo, top.anio).length} partidos
                </p>
              </div>
              <div className="ct-card">
                {partidosDeEdicion(top.continente, top.torneo, top.anio).map((p, i) => (
                  <PartidoGlobalRow
                    key={`${p.fecha}-${p.local.id}-${p.visitante.id}-${i}`}
                    partido={p}
                    anio={top.anio}
                    onOpen={(partido) => push({ kind: 'partido', partido: partido as typeof p })}
                  />
                ))}
              </div>
            </>
          ) : null}
        </div>
      </IonContent>

      {top.kind === 'partido' && (
        <MatchScreen
          partido={partidoSeleccionDe(top.partido)}
          alineacion={alineacionDe(top.partido)}
          propiaNombre={top.partido.local.nombre}
          propiaId={top.partido.local.id}
          escudoPropiaUrl={escudoDeSeleccion(top.partido.local.id, top.partido.anio)}
          escudoRivalUrl={escudoDeSeleccion(top.partido.visitante.id, top.partido.anio)}
          banderaPropiaUrl={urlBanderaSeleccion(top.partido.local.id)}
          banderaRivalUrl={urlBanderaSeleccion(top.partido.visitante.id)}
          onClose={pop}
        />
      )}
    </IonPage>
  );
};

export default Continentes;
