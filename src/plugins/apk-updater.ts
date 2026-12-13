import { registerPlugin } from '@capacitor/core';

import type { ApkUpdaterPlugin } from '../types/github';

/**
 * Puente TS <-> nativo para descargar/instalar APKs.
 * Implementación en ApkUpdaterPlugin.kt (registrado en MainActivity).
 */
export const ApkUpdater = registerPlugin<ApkUpdaterPlugin>('ApkUpdater');
