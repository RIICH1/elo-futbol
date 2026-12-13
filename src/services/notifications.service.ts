import { LocalNotifications } from '@capacitor/local-notifications';

/**
 * Wrapper de notificaciones locales para los avisos de actualización.
 * IDs fijos: una notificación nueva reemplaza la anterior del mismo tipo.
 */

const ID_UPDATE_AVAILABLE = 1001;
const ID_DOWNLOAD_COMPLETE = 1002;

export async function getNotificationPermission(): Promise<string> {
  try {
    const perm = await LocalNotifications.checkPermissions();
    return perm.display; // 'granted' | 'denied' | 'prompt' | ...
  } catch {
    return 'unsupported'; // web u otro entorno sin soporte
  }
}

/** Pide permiso (Android 13+). Devuelve el estado resultante. */
export async function requestNotificationPermission(): Promise<string> {
  try {
    const perm = await LocalNotifications.requestPermissions();
    return perm.display;
  } catch {
    return 'unsupported';
  }
}

async function notify(id: number, title: string, body: string): Promise<boolean> {
  try {
    let perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') {
      perm = await LocalNotifications.requestPermissions();
    }
    if (perm.display !== 'granted') return false;

    await LocalNotifications.schedule({
      notifications: [{ id, title, body }],
    });
    return true;
  } catch {
    return false; // sin soporte: la UI igual muestra el estado
  }
}

export function notifyUpdateAvailable(version: string): Promise<boolean> {
  return notify(
    ID_UPDATE_AVAILABLE,
    'Actualización disponible',
    `Elo Futbol ${version} está listo para descargar`,
  );
}

export function notifyDownloadComplete(version: string): Promise<boolean> {
  return notify(
    ID_DOWNLOAD_COMPLETE,
    'Descarga completa',
    `Elo Futbol ${version} se descargó. Tocá "Instalar" para actualizar.`,
  );
}
