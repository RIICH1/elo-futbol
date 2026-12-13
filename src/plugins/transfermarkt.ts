import { registerPlugin } from '@capacitor/core';

import type { TransfermarktScraperPlugin } from '../types/transfermarkt';

/**
 * Puente TS <-> nativo.
 *
 * El nativo se registra en MainActivity.kt (antes de crear el Bridge).
 * En web (sin Android) la llamada rechaza: el servicio de ranking
 * lo captura y sirve la caché de TypeScript si existe.
 */
export const TransfermarktScraper = registerPlugin<TransfermarktScraperPlugin>(
  'TransfermarktScraper',
);
