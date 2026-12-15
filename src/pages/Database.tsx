import {
  IonButton,
  IonContent,
  IonHeader,
  IonIcon,
  IonPage,
  IonSelect,
  IonSelectOption,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import { personOutline, serverOutline } from 'ionicons/icons';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import {
  getBaseDatosAnio,
  getBaseDatosAnios,
  getBaseDatosIndex,
  type BaseDatosAnio,
  type PartidoGlobal,
} from '../services/elo.service';

import './Database.css';

/** "2024-06-20" -> "20/06/2024". */
function formatFecha(iso: string): string {
  const partes = iso.split('-');
  return partes.length === 3 ? `${partes[2]}/${partes[1]}/${partes[0]}` : iso;
}

function formatDelta(delta: number): string {
  const txt = String(Math.abs(delta).toFixed(1)).replace('.', ',');
  return delta > 0 ? `+${txt}` : delta < 0 ? `−${txt}` : txt;
}

function deltaClass(delta: number): string {
  return delta > 0 ? 'positive' : delta < 0 ? 'negative' : 'neutral';
}

function eloClass(elo: number): string {
  return elo > 0 ? 'positive' : elo < 0 ? 'negative' : 'neutral';
}

const PartidoGlobalRow: React.FC<{ partido: PartidoGlobal }> = ({ partido: p }) => (
  <div className="bd-partido-row">
    <div className="bd-partido-fecha">{formatFecha(p.fecha)}</div>
    <div className="bd-partido-main">
      <div className="bd-partido-line1">
        <b>{p.local.nombre}</b>{' '}
        <span className="bd-partido-score">
          {p.golesLocal}–{p.golesVisitante}
        </span>{' '}
        <b>{p.visitante.nombre}</b>
        {p.detalle ? <span className="bd-partido-cond"> {p.detalle}</span> : null}
      </div>
      <div className="bd-partido-torneo">
        {p.torneo}
        {p.etapa ? ` · ${p.etapa}` : ''}
        {p.sede === 'neutral' ? ' · sede neutral' : ''}
        {p.oficial === false ? ' · No oficial (W atenuado)' : ''}
      </div>
      <div className="bd-partido-deltas">
        <span className={`bd-delta ${deltaClass(p.deltaEloLocal)}`}>
          {p.local.nombre} ΔELO {formatDelta(p.deltaEloLocal)}
        </span>
        <span className={`bd-delta ${deltaClass(p.deltaEloVisitante)}`}>
          {p.visitante.nombre} ΔELO {formatDelta(p.deltaEloVisitante)}
        </span>
      </div>
    </div>
  </div>
);

/**
 * Pestaña Base de Datos: cerebro de la app. Solo lectura — la carga desde
 * 1888 la hace `generate_base_datos_global.cjs` en la PC (checkpoints por
 * año) y acá se consulta qué hay cargado y cómo quedó distribuido el ELO.
 */
const Database: React.FC = () => {
  const navigate = useNavigate();
  const index = useMemo(() => getBaseDatosIndex(), []);
  const aniosDisponibles = useMemo(() => getBaseDatosAnios(), []);
  const [selectedYear, setSelectedYear] = useState<number>(() => aniosDisponibles[0]?.anio ?? 0);

  const datosAnio: BaseDatosAnio | null = useMemo(
    () => (selectedYear ? getBaseDatosAnio(selectedYear) : null),
    [selectedYear],
  );
  const resumenAnio = index.anios.find((a) => a.anio === selectedYear) ?? null;
  const sinJugadores = !datosAnio || datosAnio.jugadores.length === 0;

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar className="bd-toolbar">
          <IonTitle>Base de Datos</IonTitle>
        </IonToolbar>
      </IonHeader>

      <IonContent className="bd-content">
        <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Estado general */}
          <div className="bd-card">
            <div className="bd-card-title">
              <IonIcon icon={serverOutline} aria-hidden="true" /> Estado de la base
            </div>
            <p className="bd-text">{index.descripcion}</p>
            <div className="bd-grid">
              <div className="bd-stat">
                <div className="bd-stat-label">Primer año</div>
                <div className="bd-stat-value">{index.desde}</div>
              </div>
              <div className="bd-stat">
                <div className="bd-stat-label">Último año procesado</div>
                <div className="bd-stat-value">{index.ultimoAnioProcesado ?? '—'}</div>
              </div>
              <div className="bd-stat">
                <div className="bd-stat-label">Sistema ELO</div>
                <div className="bd-stat-value">{index.sistemaElo}</div>
              </div>
              <div className="bd-stat">
                <div className="bd-stat-label">Sincronización</div>
                <div className="bd-stat-value">
                  {index.sincronizando ? 'Sincronizando…' : 'Embebida (sin sincronizar)'}
                </div>
              </div>
            </div>
            <div className="bd-checkpoints">
              {Object.entries(index.checkpoints).map(([anio, cp]) => (
                <span key={anio} className="bd-chip">
                  {anio} · {cp.estado} · {cp.seleccionesScrapeadas} selecciones scrapeadas
                </span>
              ))}
            </div>
            <p className="bd-text bd-text-sm">
              La carga la hace el script en la PC desde {index.desde} con checkpoints por año; la app
              solo lee estos datos embebidos.
            </p>
          </div>

          {/* Selector de año */}
          <div className="bd-card">
            <div className="bd-card-title">Año cargado</div>
            <IonSelect
              className="bd-select"
              value={selectedYear}
              onIonChange={(e) => setSelectedYear(Number(e.detail.value))}
              interface="popover"
              aria-label="Año de la Base de Datos"
            >
              {aniosDisponibles.map((a) => (
                <IonSelectOption key={a.anio} value={a.anio}>
                  {a.anio}
                </IonSelectOption>
              ))}
            </IonSelect>

            {datosAnio && resumenAnio ? (
              <>
                <div className="bd-grid" style={{ marginTop: '12px' }}>
                  <div className="bd-stat">
                    <div className="bd-stat-label">Partidos cargados</div>
                    <div className="bd-stat-value">{resumenAnio.partidos}</div>
                  </div>
                  <div className="bd-stat">
                    <div className="bd-stat-label">Selecciones con ELO</div>
                    <div className="bd-stat-value">{resumenAnio.selecciones}</div>
                  </div>
                  <div className="bd-stat">
                    <div className="bd-stat-label">Jugadores</div>
                    <div className="bd-stat-value">{resumenAnio.jugadores}</div>
                  </div>
                  <div className="bd-stat">
                    <div className="bd-stat-label">Torneos</div>
                    <div className="bd-stat-value bd-stat-value-sm">
                      {resumenAnio.torneos.join(', ') || '—'}
                    </div>
                  </div>
                </div>

                {sinJugadores && (
                  <div className="bd-sin-datos" role="status">
                    <IonIcon icon={personOutline} className="bd-sin-datos-icon" aria-hidden="true" />
                    <p className="bd-text" style={{ margin: 0 }}>
                      Sin datos de jugadores para este año
                    </p>
                    <p className="bd-text bd-text-sm" style={{ margin: 0 }}>
                      Transfermarkt no publica alineaciones para {selectedYear}; este año alimenta
                      Selecciones y Partidos, no la pestaña Jugadores.
                    </p>
                  </div>
                )}
              </>
            ) : (
              <p className="bd-text">Todavía no hay datos cargados para este año.</p>
            )}
          </div>

          {/* ELO al cierre del año */}
          {datosAnio && datosAnio.selecciones.length > 0 && (
            <div className="bd-card">
              <div className="bd-card-title">
                Selecciones al cierre de {datosAnio.anio} (ELO multilateral)
              </div>
              {datosAnio.selecciones.map((s) => (
                <div key={s.id} className="bd-seleccion-row">
                  <div className="bd-seleccion-main">
                    <b>{s.nombre}</b>
                    <span className="bd-seleccion-sub">
                      V{s.victorias} E{s.empates} D{s.derrotas} · {s.pj} PJ · GF {s.gf} · GC {s.gc}
                    </span>
                  </div>
                  <span className={`bd-elo-cierre ${eloClass(s.eloCierre)}`}>
                    {s.eloCierre}
                    <span className="bd-elo-cierre-label">ELO</span>
                  </span>
                </div>
              ))}
              <IonButton
                color="success"
                fill="outline"
                style={{ marginTop: '12px' }}
                onClick={() => navigate('/?view=selecciones')}
              >
                Ver ranking de Selecciones
              </IonButton>
            </div>
          )}

          {/* Partidos del año */}
          {datosAnio && datosAnio.partidos.length > 0 && (
            <div className="bd-card">
              <div className="bd-card-title">Partidos de {datosAnio.anio}</div>
              {datosAnio.partidos.map((p, i) => (
                <PartidoGlobalRow
                  key={`${p.fecha}-${p.local.id}-${p.visitante.id}-${p.golesLocal}-${p.golesVisitante}-${i}`}
                  partido={p}
                />
              ))}
              <IonButton
                color="success"
                fill="outline"
                style={{ marginTop: '12px' }}
                onClick={() => navigate('/?view=jugadores')}
              >
                Ver Jugadores
              </IonButton>
            </div>
          )}

          {index.notas.length > 0 && (
            <div className="bd-card">
              <div className="bd-card-title">Notas</div>
              {index.notas.map((nota, i) => (
                <p key={i} className="bd-text bd-text-sm" style={{ margin: '4px 0' }}>
                  {nota}
                </p>
              ))}
              {index.conflictos.length > 0 && (
                <p className="bd-text bd-text-sm" style={{ margin: '4px 0' }}>
                  Conflictos entre páginas de TM: {index.conflictos.length} (ver index.json).
                </p>
              )}
            </div>
          )}
        </div>
      </IonContent>
    </IonPage>
  );
};

export default Database;
