import {
  IonButton,
  IonContent,
  IonHeader,
  IonIcon,
  IonPage,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import { chevronBackOutline, chevronForwardOutline } from 'ionicons/icons';
import { App as CapacitorApp } from '@capacitor/app';
import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';

import {
  getBaseDatosAnio,
  getBaseDatosAnios,
  urlBanderaSeleccion,
  type PartidoGlobal,
} from '../services/elo.service';
import {
  alineacionDe,
  escudoDeSeleccion,
  MatchScreen,
  PartidoGlobalRow,
  partidoSeleccionDe,
} from '../components/MatchScreen';

import './Database.css';

type NivelDatos =
  | { kind: 'root' }
  | { kind: 'anio'; anio: number }
  | { kind: 'partido'; partido: PartidoGlobal; anio: number };

/**
 * Pestaña Datos (Base de Datos, Esqueleto Modal §8): lista por año → partidos
 * del año agrupados por torneo → Modal de Partido. Sin selector de año:
 * navegar por niveles, un toque = un nivel más adentro.
 */
const Database: React.FC = () => {
  const location = useLocation();
  const [stack, setStack] = useState<NivelDatos[]>([{ kind: 'root' }]);
  const top = stack[stack.length - 1];

  const anios = useMemo(() => getBaseDatosAnios(), []);

  const push = (nivel: NivelDatos) => setStack((prev) => [...prev, nivel]);
  const pop = () => setStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));

  // Botón atrás de Android: un nivel afuera. En el partido manda MatchScreen.
  useEffect(() => {
    if (location.pathname !== '/datos' || stack.length <= 1 || top.kind === 'partido') return;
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
    top.kind === 'root' ? 'Datos' : top.kind === 'anio' ? String(top.anio) : 'Partido';

  const datosAnio = top.kind === 'anio' ? getBaseDatosAnio(top.anio) : null;

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar className="bd-toolbar">
          <IonTitle>{titulo}</IonTitle>
        </IonToolbar>
      </IonHeader>

      <IonContent className="bd-content">
        <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {top.kind === 'root' && (
            <div className="bd-card">
              <div className="bd-card-title">Años</div>
              {anios.map((a) => (
                <div
                  key={a.anio}
                  className="bd-partido-row bd-partido-row-tap"
                  role="button"
                  tabIndex={0}
                  onClick={() => push({ kind: 'anio', anio: a.anio })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') push({ kind: 'anio', anio: a.anio });
                  }}
                >
                  <div className="bd-partido-main">
                    <div className="bd-partido-line1">
                      <b>
                        {a.anio} · {a.partidos.length} {a.partidos.length === 1 ? 'partido' : 'partidos'}
                      </b>
                    </div>
                    <div className="bd-partido-torneo">
                      {[...new Set(a.partidos.map((p) => p.torneo))].join(' · ')}
                    </div>
                  </div>
                  <IonIcon icon={chevronForwardOutline} className="bd-partido-chevron" aria-hidden="true" />
                </div>
              ))}
            </div>
          )}

          {top.kind === 'anio' && (
            <>
              <IonButton
                color="success"
                fill="outline"
                size="small"
                onClick={pop}
                style={{ alignSelf: 'flex-start' }}
              >
                <IonIcon icon={chevronBackOutline} slot="start" />
                Años
              </IonButton>

              {datosAnio && datosAnio.partidos.length > 0 ? (
                <div className="bd-card">
                  {(() => {
                    const grupos = new Map<string, PartidoGlobal[]>();
                    for (const p of datosAnio.partidos) {
                      const lista = grupos.get(p.torneo) ?? [];
                      lista.push(p);
                      grupos.set(p.torneo, lista);
                    }
                    return [...grupos.entries()].map(([torneo, lista]) => (
                      <div key={torneo}>
                        <div className="bd-torneo-title">
                          {torneo} · {lista.length} {lista.length === 1 ? 'partido' : 'partidos'}
                        </div>
                        {lista.map((p, i) => (
                          <PartidoGlobalRow
                            key={`${p.fecha}-${p.local.id}-${p.visitante.id}-${p.golesLocal}-${p.golesVisitante}-${torneo}-${i}`}
                            partido={p}
                            anio={datosAnio.anio}
                            onOpen={(partido) => push({ kind: 'partido', partido, anio: datosAnio.anio })}
                          />
                        ))}
                      </div>
                    ));
                  })()}
                </div>
              ) : (
                <div className="bd-card">
                  <p className="bd-text" style={{ margin: 0 }}>
                    Sin partidos para este año.
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      </IonContent>

      {top.kind === 'partido' && (
        <MatchScreen
          partido={partidoSeleccionDe(top.partido)}
          alineacion={alineacionDe(top.partido)}
          propiaNombre={top.partido.local.nombre}
          propiaId={top.partido.local.id}
          escudoPropiaUrl={escudoDeSeleccion(top.partido.local.id, top.anio)}
          escudoRivalUrl={escudoDeSeleccion(top.partido.visitante.id, top.anio)}
          banderaPropiaUrl={urlBanderaSeleccion(top.partido.local.id)}
          banderaRivalUrl={urlBanderaSeleccion(top.partido.visitante.id)}
          onClose={pop}
        />
      )}
    </IonPage>
  );
};

export default Database;
