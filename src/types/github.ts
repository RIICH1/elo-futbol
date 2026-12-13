import type { PluginListenerHandle } from '@capacitor/core';

/** Tipos de la API pública de GitHub Releases (subconjunto usado). */
export interface GithubAsset {
  id: number;
  name: string;
  content_type: string;
  size: number;
  browser_download_url: string;
}

export interface GithubRelease {
  tag_name: string;
  name: string;
  body: string;
  html_url: string;
  published_at: string;
  assets: GithubAsset[];
}

export interface UpdateInfo {
  currentVersion: string;
  /** null si todavía no hay releases publicadas en el repo. */
  latestRelease: GithubRelease | null;
  hasUpdate: boolean;
  /** Asset APK de la release (el primero que matchee), si existe. */
  apkAsset: GithubAsset | null;
  checkedAt: number;
  fromCache: boolean;
  error?: string;
}

// ------------------------------------------------------------------
// Plugin nativo ApkUpdater (Kotlin)
// ------------------------------------------------------------------

export interface DownloadProgressEvent {
  /** 0..100, o -1 si el servidor no manda Content-Length. */
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
}

export interface ApkDownloadResult {
  path: string;
  fileName: string;
  sizeBytes: number;
}

export interface InstallResult {
  success: boolean;
  /** false => falta el permiso de instalación de fuentes desconocidas. */
  canInstall: boolean;
}

export interface ApkUpdaterPlugin {
  downloadApk(options: {
    url: string;
    fileName?: string;
  }): Promise<ApkDownloadResult>;
  installApk(options: { path: string }): Promise<InstallResult>;
  canInstallPackages(): Promise<{ canInstall: boolean }>;
  openInstallPermissionSettings(): Promise<void>;
  addListener(
    eventName: 'downloadProgress',
    listener: (event: DownloadProgressEvent) => void,
  ): Promise<PluginListenerHandle>;
}
