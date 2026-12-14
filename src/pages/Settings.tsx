import {
  IonBadge,
  IonButton,
  IonCard,
  IonCardContent,
  IonCardHeader,
  IonCardTitle,
  IonContent,
  IonHeader,
  IonIcon,
  IonItem,
  IonLabel,
  IonList,
  IonPage,
  IonProgressBar,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import {
  checkmarkCircleOutline,
  downloadOutline,
  notificationsOutline,
  openOutline,
  refreshOutline,
} from 'ionicons/icons';
import { useEffect, useRef, useState } from 'react';

import { ApkUpdater } from '../plugins/apk-updater';
import {
  checkForUpdate,
  getCurrentVersion,
  nextVersion,
  REPO_OWNER,
  REPO_NAME,
} from '../services/github.service';
import {
  getNotificationPermission,
  notifyDownloadComplete,
  notifyUpdateAvailable,
  requestNotificationPermission,
} from '../services/notifications.service';
import type { UpdateInfo } from '../types/github';
import './Settings.css';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

// --------------------------------------------------------------------
// Pestaña de configuración / actualizaciones
// --------------------------------------------------------------------

const Settings: React.FC = () => {
  const [currentVersion, setCurrentVersion] = useState<string>('—');
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [checking, setChecking] = useState(true);
  const [checkError, setCheckError] = useState<string | null>(null);

  const [downloading, setDownloading] = useState(false);
  /** 0..1 para IonProgressBar; -1 => indeterminado (sin Content-Length). */
  const [progress, setProgress] = useState(-1);
  const [downloadedPath, setDownloadedPath] = useState<string | null>(null);
  const [installBlocked, setInstallBlocked] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [notifPermission, setNotifPermission] = useState<string>('prompt');
  const busyRef = useRef(false);

  const refreshNotificationPermission = async () => {
    setNotifPermission(await getNotificationPermission());
  };

  const runCheck = async (force: boolean) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setChecking(true);
    setCheckError(null);
    try {
      const info = await checkForUpdate({ force });
      setUpdateInfo(info);
      setCurrentVersion(info.currentVersion);
      if (info.error) setCheckError(info.error);
      if (info.hasUpdate && info.latestRelease) {
        // Aviso al detectar actualización (pide permiso si hace falta).
        void notifyUpdateAvailable(info.latestRelease.tag_name);
        void refreshNotificationPermission();
      }
    } catch (err) {
      setCheckError(
        err instanceof Error ? err.message : 'No se pudo consultar GitHub Releases.',
      );
    } finally {
      busyRef.current = false;
      setChecking(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const version = await getCurrentVersion();
      if (!cancelled) setCurrentVersion(version);
      await refreshNotificationPermission();
      await runCheck(false);
    })();
    return () => {
      cancelled = true;
    };
    // Montaje único: runCheck/refreshNotificationPermission estables en la práctica.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const release = updateInfo?.latestRelease ?? null;
  const apkAsset = updateInfo?.apkAsset ?? null;
  const hasUpdate = updateInfo?.hasUpdate ?? false;

  const launchInstaller = async (path: string): Promise<void> => {
    const result = await ApkUpdater.installApk({ path });
    if (!result.success && !result.canInstall) {
      setInstallBlocked(true);
    } else if (result.success) {
      setInstallBlocked(false);
    }
  };

  const handleDownload = async () => {
    if (!apkAsset || busyRef.current) return;
    busyRef.current = true;
    setDownloading(true);
    setProgress(-1);
    setActionError(null);
    setInstallBlocked(false);

    const handle = await ApkUpdater.addListener('downloadProgress', (event) => {
      setProgress(event.progress >= 0 ? event.progress / 100 : -1);
    });

    try {
      const result = await ApkUpdater.downloadApk({
        url: apkAsset.browser_download_url,
        fileName: apkAsset.name,
      });
      setDownloadedPath(result.path);
      setProgress(1);
      if (release) void notifyDownloadComplete(release.tag_name);
      // La descarga fue pedida por el usuario: abrir el instalador ahora.
      // Android igual pide su confirmación y el permiso de instalación.
      await launchInstaller(result.path);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'No se pudo descargar la actualización.',
      );
    } finally {
      await handle.remove().catch(() => undefined);
      busyRef.current = false;
      setDownloading(false);
    }
  };

  const handleInstall = async () => {
    if (!downloadedPath || busyRef.current) return;
    busyRef.current = true;
    setActionError(null);
    try {
      await launchInstaller(downloadedPath);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'No se pudo abrir el instalador.',
      );
    } finally {
      busyRef.current = false;
    }
  };

  const handleOpenInstallSettings = async () => {
    try {
      await ApkUpdater.openInstallPermissionSettings();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'No se pudo abrir el ajuste de instalación.',
      );
    }
  };

  const handleRequestNotifications = async () => {
    setNotifPermission(await requestNotificationPermission());
  };

  const notifGranted = notifPermission === 'granted';

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar className="settings-toolbar">
          <IonTitle>Configuración</IonTitle>
        </IonToolbar>
      </IonHeader>

      <IonContent className="settings-content">
        <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Versión instalada */}
          <IonCard>
            <IonCardHeader>
              <IonCardTitle>Versión instalada</IonCardTitle>
            </IonCardHeader>
            <IonCardContent>
              <IonBadge color="primary">Elo Futbol {currentVersion}</IonBadge>
              <p style={{ marginTop: '8px', color: '#666', fontSize: '13px' }}>
                Repo: {REPO_OWNER}/{REPO_NAME} (GitHub Releases)
              </p>
              <p style={{ color: '#666', fontSize: '13px' }}>
                Próxima versión sugerida: {nextVersion(currentVersion)} (tags sin
                “v”: ej. 1.0.1, luego 1.1.0)
              </p>
            </IonCardContent>
          </IonCard>

          {/* Actualizaciones */}
          <IonCard>
            <IonCardHeader>
              <IonCardTitle>Actualizaciones</IonCardTitle>
            </IonCardHeader>
            <IonCardContent>
              {checking && !updateInfo ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <IonSpinner name="crescent" />
                  <span>Buscando actualizaciones en GitHub…</span>
                </div>
              ) : checkError ? (
                <p style={{ color: '#b00020' }}>{checkError}</p>
              ) : !release ? (
                <p style={{ color: '#666' }}>
                  Todavía no hay releases publicadas en GitHub. Cuando se publique
                  una versión nueva (ej. 1.1.0 con su APK adjunto), va a aparecer acá.
                </p>
              ) : (
                <>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                    <strong>{release.name || release.tag_name}</strong>
                    <IonBadge color={hasUpdate ? 'success' : 'medium'}>
                      {hasUpdate ? 'Actualización disponible' : 'Estás al día'}
                    </IonBadge>
                  </div>
                  <p style={{ color: '#666', fontSize: '13px', marginTop: '6px' }}>
                    Publicada el {formatDate(release.published_at)} · Último chequeo:{' '}
                    {updateInfo
                      ? new Date(updateInfo.checkedAt).toLocaleString('es-AR', {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : '—'}
                    {updateInfo?.fromCache ? ' (caché)' : ''}
                  </p>

                  {release.body?.trim() && (
                    <pre
                      style={{
                        whiteSpace: 'pre-wrap',
                        fontSize: '13px',
                        background: '#f5f5f5',
                        padding: '10px',
                        borderRadius: '8px',
                        marginTop: '10px',
                        maxHeight: '220px',
                        overflowY: 'auto',
                      }}
                    >
                      {release.body}
                    </pre>
                  )}

                  {apkAsset && (
                    <p style={{ fontSize: '13px', color: '#555', marginTop: '8px' }}>
                      APK: {apkAsset.name} ({formatBytes(apkAsset.size)})
                    </p>
                  )}
                </>
              )}

              <div style={{ marginTop: '12px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <IonButton
                  onClick={() => void runCheck(true)}
                  disabled={checking || downloading}
                >
                  <IonIcon slot="start" icon={refreshOutline} />
                  {checking ? 'Chequeando…' : 'Buscar actualizaciones'}
                </IonButton>

                {hasUpdate && apkAsset && !downloadedPath && (
                  <IonButton
                    color="success"
                    onClick={() => void handleDownload()}
                    disabled={downloading}
                  >
                    <IonIcon slot="start" icon={downloadOutline} />
                    {downloading ? 'Descargando…' : 'Descargar actualización'}
                  </IonButton>
                )}

                {hasUpdate && downloadedPath && (
                  <IonButton color="success" onClick={() => void handleInstall()}>
                    <IonIcon slot="start" icon={openOutline} />
                    Instalar actualización
                  </IonButton>
                )}
              </div>

              {downloading && (
                <div style={{ marginTop: '12px' }}>
                  <IonProgressBar
                    value={progress >= 0 ? progress : undefined}
                    type={progress >= 0 ? 'determinate' : 'indeterminate'}
                  />
                  <p style={{ fontSize: '13px', color: '#666' }}>
                    Descargando APK…{progress >= 0 ? ` ${Math.round(progress * 100)}%` : ''}
                  </p>
                </div>
              )}

              {downloadedPath && !downloading && (
                <p style={{ fontSize: '13px', color: '#2e7d32', marginTop: '10px' }}>
                  <IonIcon icon={checkmarkCircleOutline} /> APK descargado. Si el
                  instalador no se abrió, tocá “Instalar actualización”.
                </p>
              )}

              {installBlocked && (
                <div style={{ marginTop: '10px' }}>
                  <p style={{ fontSize: '13px', color: '#b26a00' }}>
                    Android bloqueó la instalación: falta permitir “instalar apps
                    desconocidas” para Elo Futbol. Abrí el ajuste, activá el
                    permiso y volvé acá para instalar.
                  </p>
                  <IonButton size="small" onClick={() => void handleOpenInstallSettings()}>
                    Abrir ajuste de instalación
                  </IonButton>
                </div>
              )}

              {actionError && (
                <p style={{ color: '#b00020', marginTop: '10px' }}>{actionError}</p>
              )}

              {hasUpdate && !apkAsset && release && (
                <p style={{ fontSize: '13px', color: '#666', marginTop: '10px' }}>
                  La release no trae un APK adjunto; no se puede auto-instalar desde la app.
                </p>
              )}
            </IonCardContent>
          </IonCard>

          {/* Notificaciones */}
          <IonCard>
            <IonCardHeader>
              <IonCardTitle>Notificaciones</IonCardTitle>
            </IonCardHeader>
            <IonCardContent>
              <IonList>
                <IonItem lines="none">
                  <IonIcon slot="start" icon={notificationsOutline} />
                  <IonLabel>
                    <h2>Avisos de actualización</h2>
                    <p>
                      Estado del permiso:{' '}
                      {notifGranted ? 'concedido' : notifPermission}
                    </p>
                  </IonLabel>
                  {!notifGranted && (
                    <IonButton slot="end" onClick={() => void handleRequestNotifications()}>
                      Permitir
                    </IonButton>
                  )}
                </IonItem>
              </IonList>
              <p style={{ color: '#666', fontSize: '13px' }}>
                Te avisamos cuando haya una versión nueva y cuando termine la
                descarga del APK. El permiso se pide en Android 13 o superior.
              </p>
            </IonCardContent>
          </IonCard>
        </div>
      </IonContent>
    </IonPage>
  );
};

export default Settings;
