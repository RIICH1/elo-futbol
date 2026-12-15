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
import { useEffect, useState } from 'react';

import {
  getContinentes,
  type ContinenteResumen,
  type TorneoContinental,
} from '../services/elo.service';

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

const Continentes: React.FC = () => {
  const [continentes, setContinentes] = useState<ContinenteResumen[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [seleccionado, setSeleccionado] = useState<ContinenteResumen | null>(null);
  const [torneoSel, setTorneoSel] = useState<TorneoContinental | null>(null);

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

  const titulo = torneoSel?.nombre ?? seleccionado?.nombre ?? 'Continentes';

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
          ) : torneoSel && seleccionado ? (
            <>
              <div className="ct-card">
                <IonButton
                  className="ct-back"
                  color="success"
                  fill="outline"
                  size="small"
                  onClick={() => setTorneoSel(null)}
                >
                  <IonIcon icon={chevronBackOutline} slot="start" />
                  {seleccionado.nombre}
                </IonButton>
                <div className="ct-row" style={{ borderBottom: 0, paddingBottom: 2 }}>
                  <LogoConFallback url={torneoSel.logo} icono={trophyOutline} monocromo={torneoSel.monocromo} />
                  <div className="ct-main">
                    <b>{torneoSel.nombre}</b>
                    <span className="ct-sub">
                      {torneoSel.tipo === 'selecciones' ? 'Competición de selecciones' : 'Competición de clubes'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="ct-card">
                <div className="ct-card-title">
                  {torneoSel.tipo === 'selecciones' ? 'Selecciones' : 'Equipos'}
                </div>
                {torneoSel.tipo === 'selecciones' ? (
                  seleccionado.selecciones.length > 0 ? (
                    <>
                      {seleccionado.selecciones.map((s) => (
                        <div key={s.id} className="ct-row">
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
                        </div>
                      ))}
                      <p className="ct-text" style={{ marginTop: '10px', marginBottom: 0 }}>
                        Selecciones de la confederación ordenadas por ELO. El historial por edición
                        de este torneo todavía no está cargado.
                      </p>
                    </>
                  ) : (
                    <p className="ct-text" style={{ margin: 0 }}>
                      Sin selecciones cargadas todavía.
                    </p>
                  )
                ) : (
                  <p className="ct-text" style={{ margin: 0 }}>
                    Sin equipos cargados todavía para esta competición.
                  </p>
                )}
              </div>
            </>
          ) : seleccionado ? (
            <>
              <div className="ct-card">
                <IonButton
                  className="ct-back"
                  color="success"
                  fill="outline"
                  size="small"
                  onClick={() => setSeleccionado(null)}
                >
                  <IonIcon icon={chevronBackOutline} slot="start" />
                  Continentes
                </IonButton>
                <div className="ct-row" style={{ borderBottom: 0, paddingBottom: 2 }}>
                  <LogoConFallback
                    url={seleccionado.escudo}
                    icono={earthOutline}
                    monocromo={seleccionado.escudoMonocromo}
                  />
                  <div className="ct-main">
                    <b>{seleccionado.nombre}</b>
                  </div>
                  <span className={`ct-elo ${eloClass(seleccionado.elo)}`}>
                    {seleccionado.elo}
                    <span className="ct-elo-label">ELO cont.</span>
                  </span>
                </div>
              </div>

              <div className="ct-card">
                <div className="ct-card-title">Competiciones</div>
                {seleccionado.torneosContinentales.length > 0 ? (
                  seleccionado.torneosContinentales.map((t) => (
                    <div
                      key={t.nombre}
                      className="ct-row ct-row-tap"
                      role="button"
                      tabIndex={0}
                      onClick={() => setTorneoSel(t)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') setTorneoSel(t);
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
            </>
          ) : (
            <div className="ct-card">
              {continentes.map((c) => (
                <div
                  key={c.confederacion}
                  className="ct-row ct-row-tap"
                  role="button"
                  tabIndex={0}
                  onClick={() => setSeleccionado(c)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') setSeleccionado(c);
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
          )}
        </div>
      </IonContent>
    </IonPage>
  );
};

export default Continentes;
