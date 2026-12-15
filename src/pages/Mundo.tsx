import {
  IonButton,
  IonContent,
  IonHeader,
  IonIcon,
  IonPage,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import {
  chevronBackOutline,
  chevronForwardOutline,
  footballOutline,
  globeOutline,
  peopleOutline,
  ribbonOutline,
  swapHorizontalOutline,
  trophyOutline,
} from 'ionicons/icons';
import { App as CapacitorApp } from '@capacitor/app';
import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';

import {
  COMPETICIONES_MUNDO,
  enriquecerPartidoGlobal,
  esTorneoDeCompeticion,
  getSelecciones,
  getTodosLosPartidosBaseDatos,
  urlBanderaSeleccion,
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
import { AnioSelector, useAnioTab } from '../components/AnioSelector';

import './ContinentesLigas.css';

type NivelMundo =
  | { kind: 'root' }
  | { kind: 'competicion'; comp: TorneoContinental }
  | { kind: 'edicion'; comp: TorneoContinental; anio: number }
  | { kind: 'partido'; partido: PartidoGlobal & { anio: number } };

/**
 * Ícono genérico por competición cuando no hay emblema propio: trofeo solo
 * para la Copa del Mundo; el resto usa una silueta distinta según su tipo,
 * siempre junto al nombre (nunca como si fuera el logo oficial).
 */
const ICONO_POR_COMPETICION: Record<string, string> = {
  'Copa del Mundo': trophyOutline,
  'Copa Confederaciones': globeOutline,
  'Finalissima CONMEBOL-UEFA': peopleOutline,
  'Copa Intercontinental': footballOutline,
  'Mundial de Clubes': ribbonOutline,
  'Amistosos intercontinentales': swapHorizontalOutline,
};

/** Logo oficial transparente sobre el tema oscuro, sin caja. */
const LogoConFallback: React.FC<{
  url: string | null;
  monocromo?: boolean;
  nombre?: string;
}> = ({ url, monocromo, nombre }) => {
  const [error, setError] = useState(false);
  if (!url || error) {
    return (
      <IonIcon
        className="ct-icono"
        icon={(nombre && ICONO_POR_COMPETICION[nombre]) || trophyOutline}
        aria-hidden="true"
      />
    );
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

/**
 * Pestaña Mundo (Esqueleto Modal §3): competiciones mundiales e
 * intercontinentales. Un toque por nivel: competición → edición → partido.
 * Un partido entre dos continentes distintos pertenece acá, nunca a un
 * continente.
 */
const Mundo: React.FC = () => {
  const location = useLocation();
  const [stack, setStack] = useState<NivelMundo[]>([{ kind: 'root' }]);
  const top = stack[stack.length - 1];
  const [confPorId, setConfPorId] = useState<Map<number, string>>(new Map());
  const [cargando, setCargando] = useState(true);

  // Corte temporal por año (persistido por pestaña): solo competiciones
  // fundadas hasta ese año y ediciones jugadas hasta ese año.
  const [anio, anios, setAnioTab] = useAnioTab('mundo', 1890);
  const cambiarAnio = (next: number) => {
    setAnioTab(next);
    setStack([{ kind: 'root' }]);
  };

  const competicionesVisibles = useMemo(
    () =>
      COMPETICIONES_MUNDO.filter((c) => c.fundacion <= anio).sort(
        (a, b) => a.fundacion - b.fundacion || a.nombre.localeCompare(b.nombre, 'es'),
      ),
    [anio],
  );

  useEffect(() => {
    let cancelado = false;
    getSelecciones()
      .then((lista) => {
        if (cancelado) return;
        setConfPorId(new Map(lista.map((s) => [s.id, s.confederacion])));
      })
      .catch(() => {
        if (!cancelado) setConfPorId(new Map());
      })
      .finally(() => {
        if (!cancelado) setCargando(false);
      });
    return () => {
      cancelado = true;
    };
  }, []);

  const partidosEnriquecidos = useMemo(
    () =>
      getTodosLosPartidosBaseDatos().map((p) => enriquecerPartidoGlobal(p, confPorId)),
    [confPorId],
  );

  const partidosDeComp = (comp: TorneoContinental) =>
    partidosEnriquecidos.filter(
      (p) =>
        p.anio <= anio &&
        (p.scope === 'world' || p.scope === 'intercontinental') &&
        esTorneoDeCompeticion(p.torneo, comp.nombre),
    );

  const edicionesDe = (comp: TorneoContinental) => {
    const porAnio = new Map<number, number>();
    for (const p of partidosDeComp(comp)) {
      porAnio.set(p.anio, (porAnio.get(p.anio) ?? 0) + 1);
    }
    return [...porAnio.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([anio, cantidad]) => ({ anio, cantidad }));
  };

  const partidosDeEdicion = (comp: TorneoContinental, anio: number) =>
    partidosDeComp(comp)
      .filter((p) => p.anio === anio)
      .sort((a, b) => a.fecha.localeCompare(b.fecha));

  const push = (nivel: NivelMundo) => setStack((prev) => [...prev, nivel]);
  const pop = () => setStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));

  // Botón atrás de Android: un nivel afuera. En el partido manda MatchScreen.
  useEffect(() => {
    if (location.pathname !== '/mundo' || stack.length <= 1 || top.kind === 'partido') return;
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
      ? 'Mundo'
      : top.kind === 'competicion'
        ? top.comp.nombre
        : top.kind === 'edicion'
          ? `${top.comp.nombre} · ${top.anio}`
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
          {top.kind !== 'partido' && (
            <AnioSelector anio={anio} anios={anios} onChange={cambiarAnio} />
          )}

          {top.kind === 'root' && (
            <div className="ct-card">
              {cargando ? (
                <p className="ct-text" style={{ margin: 0 }} aria-busy="true">
                  Cargando competiciones…
                </p>
              ) : competicionesVisibles.length === 0 ? (
                <p className="ct-text" style={{ margin: 0 }}>
                  Sin competiciones todavía en este año.
                </p>
              ) : (
                competicionesVisibles.map((comp) => (
                  <div
                    key={comp.nombre}
                    className="ct-row ct-row-tap"
                    role="button"
                    tabIndex={0}
                    onClick={() => push({ kind: 'competicion', comp })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') push({ kind: 'competicion', comp });
                    }}
                  >
                    <LogoConFallback url={comp.logo} monocromo={comp.monocromo} nombre={comp.nombre} />
                    <div className="ct-main">
                      <b>{comp.nombre}</b>
                      <span className="ct-sub">
                        {comp.tipo === 'selecciones' ? 'Selecciones' : 'Clubes'} · desde {comp.fundacion}
                      </span>
                    </div>
                    <IonIcon icon={chevronForwardOutline} aria-hidden="true" />
                  </div>
                ))
              )}
            </div>
          )}

          {top.kind === 'competicion' && (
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
                  Mundo
                </IonButton>
                <div className="ct-row" style={{ borderBottom: 0, paddingBottom: 2 }}>
                  <LogoConFallback url={top.comp.logo} monocromo={top.comp.monocromo} nombre={top.comp.nombre} />
                  <div className="ct-main">
                    <b>{top.comp.nombre}</b>
                    <span className="ct-sub">
                      {top.comp.tipo === 'selecciones' ? 'Selecciones' : 'Clubes'} · desde {top.comp.fundacion}
                    </span>
                  </div>
                </div>
              </div>

              <div className="ct-card">
                <div className="ct-card-title">Ediciones</div>
                {cargando ? (
                  <p className="ct-text" style={{ margin: 0 }} aria-busy="true">
                    Cargando ediciones…
                  </p>
                ) : edicionesDe(top.comp).length > 0 ? (
                  edicionesDe(top.comp).map((ed) => (
                    <div
                      key={ed.anio}
                      className="ct-row ct-row-tap"
                      role="button"
                      tabIndex={0}
                      onClick={() => push({ kind: 'edicion', comp: top.comp, anio: ed.anio })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          push({ kind: 'edicion', comp: top.comp, anio: ed.anio });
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
          )}

          {top.kind === 'edicion' && (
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
                  {top.comp.nombre}
                </IonButton>
                <p className="ct-text" style={{ margin: 0 }}>
                  {top.anio} · {partidosDeEdicion(top.comp, top.anio).length} partidos
                </p>
              </div>
              <div className="ct-card">
                {partidosDeEdicion(top.comp, top.anio).map((p, i) => (
                  <PartidoGlobalRow
                    key={`${p.fecha}-${p.local.id}-${p.visitante.id}-${i}`}
                    partido={p}
                    anio={top.anio}
                    onOpen={(partido) => push({ kind: 'partido', partido: partido as typeof p })}
                  />
                ))}
              </div>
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

export default Mundo;
