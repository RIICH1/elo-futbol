import { IonButton, IonIcon } from '@ionic/react';
import { chevronBackOutline, chevronForwardOutline } from 'ionicons/icons';
import { useCallback, useMemo, useState } from 'react';

import { getAniosConDatos } from '../services/elo.service';

import './AnioSelector.css';

const STORAGE_PREFIX = 'elo-futbol:anio:';

/**
 * Año seleccionado de una pestaña (corte temporal `< año >`), persistido por
 * pestaña: al volver, conserva el año. Solo ofrece años con datos cargados.
 */
export function useAnioTab(
  tab: string,
  defaultAnio: number,
): [number, number[], (anio: number) => void] {
  const anios = useMemo(() => getAniosConDatos(), []);
  const [anio, setAnioState] = useState<number>(() => {
    try {
      const guardado = Number(localStorage.getItem(`${STORAGE_PREFIX}${tab}`));
      if (Number.isFinite(guardado) && guardado > 0 && anios.includes(guardado)) return guardado;
    } catch {
      /* sin storage: se usa el default de la pestaña */
    }
    return anios.includes(defaultAnio) ? defaultAnio : (anios[anios.length - 1] ?? defaultAnio);
  });

  const setAnio = useCallback(
    (next: number) => {
      setAnioState(next);
      try {
        localStorage.setItem(`${STORAGE_PREFIX}${tab}`, String(next));
      } catch {
        /* modo privado: el año solo vive en estado de pantalla */
      }
    },
    [tab],
  );

  return [anio, anios, setAnio];
}

/**
 * Selector `< año >` con flechas: corte temporal de la pestaña. No es un
 * filtro de usuario: al cambiar, toda la vista se recalcula para ese año.
 */
export const AnioSelector: React.FC<{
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
