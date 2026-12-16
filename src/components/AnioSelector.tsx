import { IonButton, IonIcon } from '@ionic/react';
import { chevronBackOutline, chevronForwardOutline } from 'ionicons/icons';
import { useCallback, useMemo, useSyncExternalStore } from 'react';

import { getAniosConDatos } from '../services/elo.service';

import './AnioSelector.css';

const STORAGE_KEY = 'elo-futbol:anio-global';

/**
 * Año global único (`añoSeleccionado`): un solo store para toda la app.
 * Cambiarlo en cualquier pestaña mueve todas (Mundo, Continente,
 * Selecciones, Clubes, Jugadores y Datos) al mismo corte temporal. El
 * Modal de Partido no lo toca: muestra el año del partido abierto y al
 * cerrar se vuelve a este año global.
 */
let anioGlobal: number = (() => {
  const anios = getAniosConDatos();
  try {
    const guardado = Number(localStorage.getItem(STORAGE_KEY));
    if (Number.isFinite(guardado) && guardado > 0 && anios.includes(guardado)) return guardado;
  } catch {
    /* sin storage: default de abajo */
  }
  // Default: último año con datos cargados (1899 en la carga masiva 1871–1899).
  return anios[anios.length - 1] ?? 1890;
})();

const suscriptores = new Set<() => void>();

function suscribir(fn: () => void): () => void {
  suscriptores.add(fn);
  return () => {
    suscriptores.delete(fn);
  };
}

function leerAnio(): number {
  return anioGlobal;
}

export function useAnioGlobal(): [number, number[], (anio: number) => void] {
  const anio = useSyncExternalStore(suscribir, leerAnio, leerAnio);
  const anios = useMemo(() => getAniosConDatos(), []);
  const setAnio = useCallback((next: number) => {
    if (next === anioGlobal) return;
    anioGlobal = next;
    try {
      localStorage.setItem(STORAGE_KEY, String(next));
    } catch {
      /* modo privado: el año solo vive en memoria */
    }
    suscriptores.forEach((fn) => fn());
  }, []);
  return [anio, anios, setAnio];
}

/**
 * `< año >` único y fijo: pill centrado, mismo estilo en todas las
 * pantallas (incluido Datos y niveles internos). Flechas deshabilitadas
 * en los extremos del rango con datos.
 */
export const YearSelector: React.FC<{
  anio: number;
  anios: number[];
  onChange: (anio: number) => void;
}> = ({ anio, anios, onChange }) => {
  const idx = anios.indexOf(anio);
  const anterior = idx > 0 ? anios[idx - 1] : undefined;
  const siguiente = idx >= 0 && idx < anios.length - 1 ? anios[idx + 1] : undefined;

  return (
    <div className="anio-selector" role="group" aria-label="Año">
      <IonButton
        className="anio-flecha"
        fill="clear"
        color="success"
        disabled={anterior == null}
        onClick={() => anterior != null && onChange(anterior)}
        aria-label="Año anterior"
      >
        <IonIcon slot="icon-only" icon={chevronBackOutline} />
      </IonButton>
      <span className="anio-valor" aria-live="polite">
        {anio}
      </span>
      <IonButton
        className="anio-flecha"
        fill="clear"
        color="success"
        disabled={siguiente == null}
        onClick={() => siguiente != null && onChange(siguiente)}
        aria-label="Año siguiente"
      >
        <IonIcon slot="icon-only" icon={chevronForwardOutline} />
      </IonButton>
    </div>
  );
};

/** @deprecated Nombre anterior del componente; usar `YearSelector`. */
export const AnioSelector = YearSelector;
