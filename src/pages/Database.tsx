import {
  IonContent,
  IonHeader,
  IonPage,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import { useState } from 'react';

import {
  getBaseDatosAnio,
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
import { YearSelector, useAnioGlobal } from '../components/AnioSelector';

import './Database.css';

/**
 * Pestaña Datos (base global 1872–1890): sigue el `< año >` global único y
 * muestra los partidos de ese año agrupados por torneo. Abrir un partido
 * muestra su propio año en el detalle; al cerrarlo se vuelve a esta lista
 * con el año global intacto.
 */
const Database: React.FC = () => {
  const [anio, anios, setAnio] = useAnioGlobal();
  const [partidoSel, setPartidoSel] = useState<PartidoGlobal | null>(null);

  const datosAnio = getBaseDatosAnio(anio);

  const titulo = partidoSel ? 'Partido' : 'Datos';

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar className="bd-toolbar">
          <IonTitle>{titulo}</IonTitle>
        </IonToolbar>
      </IonHeader>

      <IonContent className="bd-content">
        <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {!partidoSel && <YearSelector anio={anio} anios={anios} onChange={setAnio} />}

          {!partidoSel &&
            (datosAnio && datosAnio.partidos.length > 0 ? (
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
                          onOpen={(partido) => setPartidoSel(partido)}
                        />
                      ))}
                    </div>
                  ));
                })()}
              </div>
            ) : (
              <div className="bd-card">
                <p className="bd-text" style={{ margin: 0 }}>
                  Sin datos para este año.
                </p>
              </div>
            ))}
        </div>
      </IonContent>

      {partidoSel && (
        <MatchScreen
          partido={partidoSeleccionDe(partidoSel)}
          alineacion={alineacionDe(partidoSel)}
          propiaNombre={partidoSel.local.nombre}
          propiaId={partidoSel.local.id}
          escudoPropiaUrl={escudoDeSeleccion(partidoSel.local.id, anio)}
          escudoRivalUrl={escudoDeSeleccion(partidoSel.visitante.id, anio)}
          banderaPropiaUrl={urlBanderaSeleccion(partidoSel.local.id)}
          banderaRivalUrl={urlBanderaSeleccion(partidoSel.visitante.id)}
          onClose={() => setPartidoSel(null)}
        />
      )}
    </IonPage>
  );
};

export default Database;
