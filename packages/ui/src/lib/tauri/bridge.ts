/**
 * lib/tauri/bridge.ts
 *
 * The ONLY module that imports from @tauri-apps/*. All other modules
 * in the renderer import from here, never directly from Tauri packages.
 * This is the Tauri equivalent of packages/app-electron/src/preload/index.ts.
 *
 * Dev/browser mode (Path A empirical render): when NOT running inside the
 * Tauri webview, every Tauri command falls back to a browser-safe value so the
 * Vite renderer can run in a plain browser against a manually-started daemon.
 * Set `VITE_DAEMON_PORT` to point it at that daemon (e.g. one launched with
 * `MAINFRAME_DATA_DIR=~/.mainframe_dev`). Localhost is daemon-trusted, so no
 * auth token is needed in this mode.
 */
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { listen, type Event, type UnlistenFn } from '@tauri-apps/api/event';
import { openUrl } from '@tauri-apps/plugin-opener';
import { sendNotification, isPermissionGranted, requestPermission } from '@tauri-apps/plugin-notification';
import { createWorkerSignIn } from './terminal';

/** Tauri injects this global into its webview; absent in a plain browser. */
const IS_TAURI = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** Dev daemon port from Vite env (browser mode only). */
const DEV_DAEMON_PORT = Number((import.meta.env as Record<string, string | undefined>).VITE_DAEMON_PORT) || undefined;

export interface AppInfo {
  version: string;
  author: string;
  homedir: string;
}

export async function getAppInfo(): Promise<AppInfo> {
  if (!IS_TAURI) return { version: 'dev', author: 'mainframe', homedir: '' };
  return invoke<AppInfo>('get_app_info');
}

export async function getHomedir(): Promise<string> {
  if (!IS_TAURI) return '';
  return invoke<string>('get_homedir');
}

let currentUiZoom = 1;

/**
 * The last UI page-zoom factor applied (1 = unzoomed). Native child webviews
 * (the sandbox preview) are positioned in window-logical px, so a DOM rect (CSS
 * px) must be multiplied by this to line up with its anchor under page zoom.
 */
export function getUiZoom(): number {
  return currentUiZoom;
}

/**
 * Apply native webview page zoom (scales the entire UI). Unlike the CSS `zoom`
 * property, WebKit page zoom reinterprets the viewport, so the 100vh app shell
 * stays exactly one window tall and does not overflow. No-op in browser dev mode.
 */
export async function setUiZoom(factor: number): Promise<void> {
  currentUiZoom = factor;
  if (!IS_TAURI) return;
  await getCurrentWebview().setZoom(factor);
}

export async function getDaemonPort(): Promise<number> {
  if (!IS_TAURI) {
    if (DEV_DAEMON_PORT) return DEV_DAEMON_PORT;
    throw new Error('Not running under Tauri and VITE_DAEMON_PORT is not set (browser dev mode)');
  }
  return invoke<number>('get_daemon_port');
}

export async function getDaemonStatus(): Promise<string> {
  if (!IS_TAURI) return 'ready';
  return invoke<string>('get_daemon_status');
}

/**
 * Reads the daemon auth secret from `~/.mainframe/config.json`.
 * Returns null when the daemon has not started yet or runs without auth.
 * Use this to authenticate WebSocket connections (Bearer token).
 * In browser dev mode returns null — localhost is daemon-trusted.
 */
export async function getAuthToken(): Promise<string | null> {
  if (!IS_TAURI) return null;
  return invoke<string | null>('get_auth_token', { dataDir: null });
}

/** The bearer token of the local daemon's voice routes. Null in browser dev mode, where voice has no access. */
export async function getLocalVoiceToken(): Promise<string | null> {
  if (!IS_TAURI) return null;
  return invoke<string | null>('get_local_voice_token');
}

/**
 * Opens a URL in the system's default browser (or app for custom protocols).
 * Replaces `window.mainframe.openExternal` from the Electron preload.
 * Falls back to `window.open` in browser dev mode.
 */
export async function openExternal(url: string): Promise<void> {
  if (!IS_TAURI) {
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }
  await openUrl(url);
}

export function onCloseTabMenu(callback: () => void): Promise<UnlistenFn> {
  if (!IS_TAURI) return Promise.resolve(() => {});
  return listen('menu:close-tab', callback, { target: getCurrentWebview().label });
}

export function onDaemonStatus(callback: (status: string) => void): Promise<UnlistenFn> {
  if (!IS_TAURI) {
    callback('ready');
    return Promise.resolve(() => {});
  }
  return listen<string>('daemon:status', (event: Event<string>) => callback(event.payload));
}

/**
 * Reveals `path` in the system file manager (Finder / Explorer / Nautilus).
 * No-op in browser dev mode.
 */
export async function showItemInFolder(path: string): Promise<void> {
  if (!IS_TAURI) return;
  await invoke<void>('show_item_in_folder', { path });
}

/**
 * Opens `path` with its default application (HTML in the default browser).
 * Path must be a regular, non-executable file under the user home directory.
 * No-op in browser dev mode.
 */
export async function openPath(path: string): Promise<void> {
  if (!IS_TAURI) return;
  await invoke<void>('open_path', { path });
}

/**
 * Reads a text file from disk. Path must be under the user home directory.
 * Returns null in browser dev mode or when the file is not found.
 */
export async function readFile(path: string): Promise<string | null> {
  if (!IS_TAURI) return null;
  return invoke<string | null>('read_file', { path });
}

/**
 * Reads a binary file from disk and returns its contents as a base64 string.
 * Path must be under the user home directory.
 * Returns null in browser dev mode or when the file is not found.
 * Used by image and PDF viewers which cannot work with UTF-8 text.
 */
export async function readFileBase64(path: string): Promise<string | null> {
  if (!IS_TAURI) return null;
  return invoke<string | null>('read_file_base64', { path });
}

/**
 * Shows an OS-native notification. No-op in browser dev mode.
 *
 * Permission is requested on first use: `sendNotification` silently does nothing
 * on a machine that never granted it, so a send without this gate is invisible.
 */
export async function showNotification(title: string, body?: string): Promise<void> {
  if (!IS_TAURI) return;
  let granted = await isPermissionGranted();
  if (!granted) granted = (await requestPermission()) === 'granted';
  if (!granted) {
    console.warn('[tauri/bridge] notification permission denied; skipping', title);
    return;
  }
  sendNotification({ title, body });
}

import type { UpdateStatus, DaemonMeta } from '@qlan-ro/mainframe-types';

/** Reports user activity state to the daemon sidecar. No-op in browser dev mode. */
export async function reportActivity(state: 'active' | 'idle'): Promise<void> {
  if (!IS_TAURI) return;
  await invoke('report_activity', { state });
}

/** Triggers an update check. Returns the current update status. No-op in browser dev mode. */
export async function checkForUpdate(): Promise<UpdateStatus> {
  if (!IS_TAURI) return { state: 'not-available' };
  return invoke<UpdateStatus>('updater_check');
}

/** Downloads the available update. No-op in browser dev mode. */
export async function downloadUpdate(): Promise<void> {
  if (!IS_TAURI) return;
  await invoke('updater_download');
}

/** Installs the downloaded update. No-op in browser dev mode. */
export async function installUpdate(): Promise<void> {
  if (!IS_TAURI) return;
  await invoke('updater_install');
}

/** Subscribes to update status events. Fires `not-available` immediately in browser dev mode. */
export function onUpdateStatus(callback: (s: UpdateStatus) => void): Promise<UnlistenFn> {
  if (!IS_TAURI) {
    callback({ state: 'not-available' });
    return Promise.resolve(() => {});
  }
  return listen<UpdateStatus>('update:status', (event) => callback(event.payload));
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/**
 * Structured log shim. Under Tauri, forwards the record to the Rust
 * `host_log` command so it lands in the daily-rotating JSON log file
 * (Plan 3, decision 3). In browser dev mode falls back to console.*.
 *
 * The invoke is fire-and-forget (void); errors are caught and relegated to
 * a console.warn so a failing log write never surfaces as an app error.
 */
export function log(level: LogLevel, module: string, msg: string, data?: unknown): void {
  if (IS_TAURI) {
    void invoke('host_log', { level, module, message: msg, data: data ?? null }).catch((err) => {
      console.warn('[host] host_log invoke failed', err);
    });
    return;
  }
  const fn = console[level] ?? console.log;
  if (data !== undefined) {
    fn(`[${module}] ${msg}`, data);
  } else {
    fn(`[${module}] ${msg}`);
  }
}

/** Lists all persisted daemon entries from the host registry. */
export async function daemonsList(): Promise<DaemonMeta[]> {
  if (!IS_TAURI) return [];
  return invoke<DaemonMeta[]>('daemons_list', { dataDir: null });
}

/** Upserts (insert-or-replace) a daemon entry in the host registry. */
export async function daemonsUpsert(meta: DaemonMeta): Promise<void> {
  if (!IS_TAURI) return;
  await invoke<void>('daemons_upsert', { dataDir: null, meta });
}

/** Removes a daemon entry from the host registry by id. */
export async function daemonsRemove(id: string): Promise<void> {
  if (!IS_TAURI) return;
  await invoke<void>('daemons_remove', { dataDir: null, id });
}

/** Retrieves the stored bearer token for a daemon from the host keyring. */
export async function daemonTokenGet(id: string): Promise<string | null> {
  if (!IS_TAURI) return null;
  return invoke<string | null>('daemon_token_get', { id });
}

/** Stores a bearer token for a daemon in the host keyring. */
export async function daemonTokenSet(id: string, token: string): Promise<void> {
  if (!IS_TAURI) return;
  await invoke<void>('daemon_token_set', { id, token });
}

/**
 * Returns 'macos' | 'windows' | 'linux' | 'browser'.
 */
export async function getPlatform(): Promise<'macos' | 'windows' | 'linux' | 'browser'> {
  if (!IS_TAURI) return 'browser';
  const os = await invoke<string>('get_platform');
  if (os === 'macos' || os === 'windows' || os === 'linux') return os;
  return 'browser';
}

export const personalWorkers: NonNullable<import('@qlan-ro/mainframe-types').HostBridge['personalWorkers']> = {
  setup: (target, label) => invoke('personal_worker_setup', { target, label }),
  list: () => invoke('personal_worker_list'),
  reconnect: (workerId) => invoke('personal_worker_reconnect', { workerId }),
  disconnect: (workerId) => invoke('personal_worker_disconnect', { workerId }),
  onDisconnected: (callback) =>
    listen<{ workerId: string }>('personal-worker:disconnected', ({ payload }) => callback(payload.workerId)),
  providers: (workerId) => invoke('personal_worker_providers', { workerId }),
  installProvider: (workerId, provider) => invoke('personal_worker_install_provider', { workerId, provider }),
  signIn: (workerId, provider, opts, handlers) => createWorkerSignIn(workerId, provider, opts, handlers),
};
