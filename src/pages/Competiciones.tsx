import {
  IonButton,
  IonContent,
  IonHeader,
  IonIcon,
  IonPage,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import { chevronBackOutline, chevronForwardOutline, trophyOutline } from 'ionicons/icons';
import { useEffect, useMemo, useState } from 'react';

import {
  COMPETICIONES_INTERCONTINENTALES,
  escudoPorClubId,
  getContinentes,
  getLigas,
  pesoTorneo,
  type ContinenteResumen,
  type LigaResumen,
  type SeleccionSummary,
  type TorneoContinental,
} from '../services/elo.service';

import './ContinentesLigas.css';

function ocultarImg(e: React.SyntheticEvent<HTMLImageElement>) {
  e.currentTarget.style.display = 'none';
}

function eloClass(elo: number): string {
  return elo > 0 ? 'positive' : elo < 0 ? 'negative' : 'neutral';
}

/** Logo oficial transparente; monocromo (blanco puro) si es de una sola tinta oscura. */
const LogoConFallback: React.FC<{ url: string | null; monocromo?: boolean }> = ({ url, monocromo }) => {
  const [error, setError] = useState(false);
  if (!url || error) {
    return <IonIcon className="lg-icono" icon={trophyOutline} aria-hidden="true" />;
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

type DetalleCompeticion =
  | { kind: 'liga'; liga: LigaResumen }
  | { kind: 'selecciones'; titulo: string; subtitulo: string; selecciones: SeleccionSummary[] }
  | { kind: 'vacia'; titulo: string; subtitulo: string };

const Competiciones: React.FC = () => {
  const ligas = useMemo(() => getLigas(), []);
  const [continentes, setContinentes] = useState<ContinenteResumen[] | null>(null);
  const [detalle, setDetalle] = useState<DetalleCompeticion | null>(null);

  useEffect(() => {
    let cancelado = false;
    getContinentes()
      .then((lista) => {
        if (!cancelado) setContinentes(lista);
      })
      .catch(() => {
        if (!cancelado) setContinentes([]);
      });
    return () => {
      cancelado = true;
    };
  }, []);

  const ligasConDatos = ligas.filter((l) => l.conDatos);
  const ligasSinDatos = ligas.filter((l) => !l.conDatos);

  const todasLasSelecciones = useMemo<SeleccionSummary[]>(() => {
    const porId = new Map<number, SeleccionSummary>();
    for (const c of continentes ?? []) {
      for (const s of c.selecciones) porId.set(s.id, s);
    }
    return [...porId.values()].sort((a, b) => b.elo - a.elo || a.nombre.localeCompare(b.nombre, 'es'));
  }, [continentes]);

  const abrirTorneo = (t: TorneoContinental, continente?: ContinenteResumen) => {
    if (t.tipo === 'selecciones') {
      setDetalle({
        kind: 'selecciones',
        titulo: t.nombre,
        subtitulo: continente ? `Selecciones de ${continente.nombre}` : 'Selecciones',
        selecciones: continente
          ? continente.selecciones
          : todasLasSelecciones,
      });
    } else {
      setDetalle({
        kind: 'vacia',
        titulo: t.nombre,
        subtitulo: continente ? continente.nombre : 'Intercontinental',
      });
    }
  };

  const filasSelecciones = (selecciones: SeleccionSummary[]) =>
    selecciones.map((s) => (
      <div key={s.id} className="lg-row">
        {s.escudo ? (
          <img className="lg-escudo" src={s.escudo} alt="" loading="lazy" onError={ocultarImg} />
        ) : null}
        <div className="lg-main">
          <b>{s.nombre}</b>
          <span className="lg-sub">
            {s.pj != null ? `${s.pj} PJ · ` : ''}
            {s.victorias != null
              ? `V${s.victorias} E${s.empates ?? 0} D${s.derrotas ?? 0}`
              : 'Sin historial cargado'}
          </span>
        </div>
        <span className={`lg-elo ${eloClass(s.elo)}`}>
          {s.elo}
          <span className="lg-elo-label">ELO</span>
        </span>
      </div>
    ));

  const tituloPantalla =
    detalle == null
      ? 'Competiciones'
      : detalle.kind === 'liga'
        ? detalle.liga.nombre
        : detalle.titulo;

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar className="lg-toolbar">
          <IonTitle>{tituloPantalla}</IonTitle>
        </IonToolbar>
      </IonHeader>

      <IonContent className="lg-content">
        <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {detalle?.kind === 'liga' ? (
            <>
              <div className="lg-card">
                <IonButton
                  className="lg-back"
                  color="success"
                  fill="outline"
                  size="small"
                  onClick={() => setDetalle(null)}
                >
                  <IonIcon icon={chevronBackOutline} slot="start" />
                  Competiciones
                </IonButton>
                <div className="lg-row" style={{ borderBottom: 0, paddingBottom: 2 }}>
                  <IonIcon className="lg-icono" icon={trophyOutline} aria-hidden="true" />
                  <div className="lg-main">
                    <b>{detalle.liga.nombre}</b>
                    <span className="lg-sub">
                      {detalle.liga.pais} · {detalle.liga.confederacion}
                      {detalle.liga.conDatos ? ` · ${detalle.liga.cantidadEquipos} equipos` : ''}
                    </span>
                  </div>
                  {detalle.liga.elo != null ? (
                    <span className={`lg-elo ${eloClass(detalle.liga.elo)}`}>
                      {detalle.liga.elo}
                      <span className="lg-elo-label">ELO liga</span>
                    </span>
                  ) : (
                    <span className="lg-elo neutral">—</span>
                  )}
                </div>
                <p className="lg-text" style={{ marginTop: '8px', marginBottom: 0 }}>
                  {detalle.liga.conDatos
                    ? 'ELO de liga: promedio ponderado por partidos jugados en el torneo de los ELO de sus clubes.'
                    : 'Sin datos cargados todavía: el ELO de esta liga se poblará cuando se carguen sus partidos.'}
                </p>
              </div>

              <div className="lg-card">
                <div className="lg-card-title">Torneos y peso</div>
                <p className="lg-text">
                  Peso por torneo: se aplicará en el próximo recálculo de ELO; todavía no modifica
                  los valores cargados.
                </p>
                {detalle.liga.torneosAsociados.map((t) => {
                  const peso = pesoTorneo(t);
                  return (
                    <div key={t} className="lg-row">
                      <div className="lg-main">
                        <b>{t}</b>
                        <span className="lg-sub">
                          {peso.categoria} · K base {peso.kBase} · peso{' '}
                          {String(peso.peso).replace('.', ',')}×
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="lg-card">
                <div className="lg-card-title">Equipos</div>
                {detalle.liga.equipos.length > 0 ? (
                  detalle.liga.equipos.map((e) => (
                    <div key={e.clubId} className="lg-row">
                      <img
                        className="lg-escudo"
                        src={escudoPorClubId(e.clubId)}
                        alt=""
                        loading="lazy"
                        onError={ocultarImg}
                      />
                      <div className="lg-main">
                        <b>{e.nombre}</b>
                        <span className="lg-sub">
                          V{e.victorias} E{e.empates} D{e.derrotas} · {e.pj} PJ · GF {e.gf} · GC {e.gc}
                        </span>
                      </div>
                      <span className={`lg-elo ${eloClass(e.elo)}`}>
                        {e.elo}
                        <span className="lg-elo-label">ELO</span>
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="lg-text" style={{ margin: 0 }}>
                    Sin datos cargados todavía.
                  </p>
                )}
              </div>
            </>
          ) : detalle ? (
            <>
              <div className="lg-card">
                <IonButton
                  className="lg-back"
                  color="success"
                  fill="outline"
                  size="small"
                  onClick={() => setDetalle(null)}
                >
                  <IonIcon icon={chevronBackOutline} slot="start" />
                  Competiciones
                </IonButton>
                <div className="lg-row" style={{ borderBottom: 0, paddingBottom: 2 }}>
                  <IonIcon className="lg-icono" icon={trophyOutline} aria-hidden="true" />
                  <div className="lg-main">
                    <b>{detalle.titulo}</b>
                    <span className="lg-sub">{detalle.subtitulo}</span>
                  </div>
                </div>
              </div>

              <div className="lg-card">
                <div className="lg-card-title">
                  {detalle.kind === 'selecciones' ? 'Selecciones' : 'Equipos'}
                </div>
                {detalle.kind === 'selecciones' ? (
                  detalle.selecciones.length > 0 ? (
                    <>
                      {filasSelecciones(detalle.selecciones)}
                      <p className="lg-text" style={{ marginTop: '10px', marginBottom: 0 }}>
                        Ordenadas por ELO. El historial por edición de este torneo todavía no está
                        cargado.
                      </p>
                    </>
                  ) : (
                    <p className="lg-text" style={{ margin: 0 }}>
                      Sin selecciones cargadas todavía.
                    </p>
                  )
                ) : (
                  <p className="lg-text" style={{ margin: 0 }}>
                    Sin equipos cargados todavía para esta competición.
                  </p>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="lg-card">
                <div className="lg-card-title">Intercontinentales / Mundiales</div>
                {COMPETICIONES_INTERCONTINENTALES.map((t) => (
                  <div
                    key={t.nombre}
                    className="lg-row lg-row-tap"
                    role="button"
                    tabIndex={0}
                    onClick={() => abrirTorneo(t)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') abrirTorneo(t);
                    }}
                  >
                    <LogoConFallback url={t.logo} monocromo={t.monocromo} />
                    <div className="lg-main">
                      <b>{t.nombre}</b>
                      <span className="lg-sub">{t.tipo === 'selecciones' ? 'Selecciones' : 'Clubes'}</span>
                    </div>
                    <IonIcon icon={chevronForwardOutline} aria-hidden="true" />
                  </div>
                ))}
              </div>

              <div className="lg-card">
                <div className="lg-card-title">Continentales</div>
                {continentes === null ? (
                  <p className="lg-text" style={{ margin: 0 }} aria-busy="true">
                    Cargando competiciones…
                  </p>
                ) : (
                  continentes.map((c) => (
                    <div key={c.confederacion}>
                      <div className="lg-section-title">{c.nombre}</div>
                      {c.torneosContinentales.map((t) => (
                        <div
                          key={t.nombre}
                          className="lg-row lg-row-tap"
                          role="button"
                          tabIndex={0}
                          onClick={() => abrirTorneo(t, c)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') abrirTorneo(t, c);
                          }}
                        >
                          <LogoConFallback url={t.logo} monocromo={t.monocromo} />
                          <div className="lg-main">
                            <b>{t.nombre}</b>
                            <span className="lg-sub">
                              {t.tipo === 'selecciones' ? 'Selecciones' : 'Clubes'}
                            </span>
                          </div>
                          <IonIcon icon={chevronForwardOutline} aria-hidden="true" />
                        </div>
                      ))}
                    </div>
                  ))
                )}
              </div>

              <div className="lg-card">
                <div className="lg-card-title">Nacionales</div>
                <div className="lg-section-title">Con datos cargados</div>
                {ligasConDatos.length > 0 ? (
                  ligasConDatos.map((l) => (
                    <div
                      key={l.codigo}
                      className="lg-row lg-row-tap"
                      role="button"
                      tabIndex={0}
                      onClick={() => setDetalle({ kind: 'liga', liga: l })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') setDetalle({ kind: 'liga', liga: l });
                      }}
                    >
                      <IonIcon className="lg-icono" icon={trophyOutline} aria-hidden="true" />
                      <div className="lg-main">
                        <b>{l.nombre}</b>
                        <span className="lg-sub">
                          {l.pais} · {l.confederacion} · {l.cantidadEquipos} equipos
                        </span>
                      </div>
                      {l.elo != null ? (
                        <span className={`lg-elo ${eloClass(l.elo)}`}>
                          {l.elo}
                          <span className="lg-elo-label">ELO liga</span>
                        </span>
                      ) : (
                        <span className="lg-elo neutral">—</span>
                      )}
                      <IonIcon icon={chevronForwardOutline} aria-hidden="true" />
                    </div>
                  ))
                ) : (
                  <p className="lg-text" style={{ margin: 0 }}>
                    Sin competiciones nacionales cargadas todavía.
                  </p>
                )}
                <div className="lg-section-title">Sin datos cargados todavía</div>
                {ligasSinDatos.map((l) => (
                  <div
                    key={l.codigo}
                    className="lg-row lg-row-tap"
                    role="button"
                    tabIndex={0}
                    onClick={() => setDetalle({ kind: 'liga', liga: l })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') setDetalle({ kind: 'liga', liga: l });
                    }}
                  >
                    <IonIcon className="lg-icono" icon={trophyOutline} aria-hidden="true" />
                    <div className="lg-main">
                      <b>{l.nombre}</b>
                      <span className="lg-sub">
                        {l.pais} · {l.confederacion}
                      </span>
                    </div>
                    <span className="lg-elo neutral">—</span>
                    <IonIcon icon={chevronForwardOutline} aria-hidden="true" />
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </IonContent>
    </IonPage>
  );
};

export default Competiciones;
