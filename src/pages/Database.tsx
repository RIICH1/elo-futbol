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
import { chevronForwardOutline } from 'ionicons/icons';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import {
  escudoHistorico,
  getAnioBaseDatosActual,
  getBaseDatosAnio,
  getBaseDatosAnios,
  setAnioBaseDatosActual,
  urlBanderaSeleccion,
  type AlineacionPartido,
  type BaseDatosAnio,
  type JugadorAlineacionGlobal,
  type PartidoGlobal,
  type PartidoSeleccion,
} from '../services/elo.service';
import { MatchDetailModal } from './Home';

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

/** Escudo de una selección en un año: histórico verificado o el actual. */
function escudoDe(id: number, anio: number): string {
  return escudoHistorico(id, anio) ?? `https://img.a.transfermarkt.technology/wappen/big/${id}.png?lm=1`;
}

function ocultarImg(e: React.SyntheticEvent<HTMLImageElement>) {
  e.currentTarget.style.display = 'none';
}

/** Adapta un partido global al detalle compartido (propia = local). */
function partidoSeleccionDe(p: PartidoGlobal): PartidoSeleccion {
  return {
    fecha: p.fecha,
    rival: p.visitante.nombre,
    rivalId: p.visitante.id,
    condicion: p.condicionLocal,
    etapa: p.etapa,
    torneo: p.torneo,
    gf: p.golesLocal,
    gc: p.golesVisitante,
    detalle: p.detalle,
    oficial: p.oficial,
    w: p.wLocal,
    resultado: p.golesLocal > p.golesVisitante ? 'V' : p.golesLocal === p.golesVisitante ? 'E' : 'D',
    deltaElo: p.deltaEloLocal,
    eloDespues: p.eloLocalDespues,
  };
}

/** Alineación real de TM (aufstellung) adaptada al detalle compartido. */
function alineacionDe(p: PartidoGlobal): AlineacionPartido | null {
  if (!p.alineaciones) return null;
  const map = (lista: JugadorAlineacionGlobal[]) =>
    lista.map((j) => ({
      tmId: j.tmId,
      nombre: j.nombre,
      posicion: j.posicion,
      foto: j.foto,
      rol: j.rol,
      goles: 0,
      amarillas: 0,
      rojas: 0,
    }));
  return {
    propia: map(p.alineaciones.local),
    rival: map(p.alineaciones.visitante),
    eventos: [],
  };
}

const PartidoGlobalRow: React.FC<{
  partido: PartidoGlobal;
  anio: number;
  onOpen: (p: PartidoGlobal) => void;
}> = ({ partido: p, anio, onOpen }) => (
  <div
    className="bd-partido-row bd-partido-row-tap"
    role="button"
    tabIndex={0}
    onClick={() => onOpen(p)}
    onKeyDown={(e) => {
      if (e.key === 'Enter' || e.key === ' ') onOpen(p);
    }}
  >
    <div className="bd-partido-fecha">{formatFecha(p.fecha)}</div>
    <div className="bd-partido-main">
      <div className="bd-partido-line1">
        <img
          className="bd-escudo"
          src={escudoDe(p.local.id, anio)}
          alt=""
          loading="lazy"
          onError={ocultarImg}
        />
        <b>{p.local.nombre}</b>
        <span className="bd-partido-score">
          {p.golesLocal}–{p.golesVisitante}
        </span>
        <b>{p.visitante.nombre}</b>
        <img
          className="bd-escudo"
          src={escudoDe(p.visitante.id, anio)}
          alt=""
          loading="lazy"
          onError={ocultarImg}
        />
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
    <IonIcon icon={chevronForwardOutline} className="bd-partido-chevron" aria-hidden="true" />
  </div>
);

/**
 * Pestaña Base de Datos: por año, sus partidos (con detalle al tocarlos) y
 * el ELO de las selecciones al cierre de ese año.
 */
const Database: React.FC = () => {
  const navigate = useNavigate();
  const aniosDisponibles = useMemo(() => getBaseDatosAnios(), []);
  const [selectedYear, setSelectedYear] = useState<number>(() => {
    const guardado = getAnioBaseDatosActual();
    return guardado != null && aniosDisponibles.some((a) => a.anio === guardado)
      ? guardado
      : (aniosDisponibles[0]?.anio ?? 0);
  });
  const [partidoSel, setPartidoSel] = useState<PartidoGlobal | null>(null);

  const datosAnio: BaseDatosAnio | null = useMemo(
    () => (selectedYear ? getBaseDatosAnio(selectedYear) : null),
    [selectedYear],
  );

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar className="bd-toolbar">
          <IonTitle>Base de Datos</IonTitle>
        </IonToolbar>
      </IonHeader>

      <IonContent className="bd-content">
        <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div className="bd-card">
            <div className="bd-card-title">Año</div>
            <IonSelect
              className="bd-select"
              value={selectedYear}
              onIonChange={(e) => {
                const anio = Number(e.detail.value);
                setSelectedYear(anio);
                setAnioBaseDatosActual(anio);
              }}
              interface="popover"
              aria-label="Año"
            >
              {aniosDisponibles.map((a) => (
                <IonSelectOption key={a.anio} value={a.anio}>
                  {a.anio}
                </IonSelectOption>
              ))}
            </IonSelect>
          </div>

          {datosAnio && datosAnio.partidos.length > 0 ? (
            <div className="bd-card">
              <div className="bd-card-title">Partidos de {datosAnio.anio}</div>
              {(() => {
                // Agrupar por torneo (conserva orden cronológico dentro de
                // cada grupo): Home Championship, FA Cup, liga, etc. (§10).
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
                        onOpen={setPartidoSel}
                      />
                    ))}
                  </div>
                ));
              })()}
            </div>
          ) : (
            datosAnio && (
              <div className="bd-card">
                <p className="bd-text" style={{ margin: 0 }}>
                  Sin partidos para este año.
                </p>
              </div>
            )
          )}

          {datosAnio && datosAnio.selecciones.length > 0 && (
            <div className="bd-card">
              <div className="bd-card-title">ELO al cierre de {datosAnio.anio}</div>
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
                onClick={() => navigate('/selecciones?view=selecciones')}
              >
                Ver ranking de Selecciones
              </IonButton>
            </div>
          )}

          {datosAnio && (datosAnio.clubes?.length ?? 0) > 0 && (
            <div className="bd-card">
              <div className="bd-card-title">ELO de clubes al cierre de {datosAnio.anio}</div>
              <p className="bd-text bd-text-sm">
                Torneos oficiales de clubes (FA Cup, SFA Cup, First Division): ELO propio por
                club, separado del de selecciones (§10).
              </p>
              {datosAnio.clubes!.map((s) => (
                <div key={s.id} className="bd-seleccion-row">
                  <img
                    className="bd-escudo"
                    src={escudoDe(s.id, datosAnio.anio)}
                    alt=""
                    loading="lazy"
                    onError={ocultarImg}
                  />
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
            </div>
          )}
        </div>
      </IonContent>

      {partidoSel && (
        <MatchDetailModal
          partido={partidoSeleccionDe(partidoSel)}
          alineacion={alineacionDe(partidoSel)}
          seleccionNombre={partidoSel.local.nombre}
          escudoPropiaUrl={escudoDe(partidoSel.local.id, datosAnio?.anio ?? selectedYear)}
          escudoRivalUrl={escudoDe(partidoSel.visitante.id, datosAnio?.anio ?? selectedYear)}
          banderaPropiaUrl={urlBanderaSeleccion(partidoSel.local.id)}
          banderaRivalUrl={urlBanderaSeleccion(partidoSel.visitante.id)}
          onClose={() => setPartidoSel(null)}
          onPlayerTap={() => {}}
        />
      )}
    </IonPage>
  );
};

export default Database;
