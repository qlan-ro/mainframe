/**
 * The Tauri commands and events behind `TauriAdapter`. Only lib/host imports this folder.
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
import { getCurrentWindow } from '@tauri-apps/api/window';
import { listen, type Event, type UnlistenFn } from '@tauri-apps/api/event';
import { openUrl } from '@tauri-apps/plugin-opener';

/** Tauri injects this global into its webview; absent in a plain browser. */
const IS_TAURI = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** Dev daemon port from Vite env (browser mode only). */
const DEV_DAEMON_PORT = Number((import.meta.env as Record<string, string | undefined>).VITE_DAEMON_PORT) || undefined;

export interface AppInfo {
  version: string;
  author: string;
  homedir: string;
  computerName?: string;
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
  await invoke<void>('set_ui_zoom', { factor });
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

export async function getDaemonFailure(): Promise<string | null> {
  return invoke<string | null>('get_daemon_failure');
}

export async function ownsDaemon(pid: number): Promise<boolean> {
  return invoke<boolean>('owns_daemon', { pid });
}

/** The bearer token of the local daemon's voice routes. Null in browser dev mode, where voice has no access. */
export async function getLocalVoiceToken(): Promise<string | null> {
  if (!IS_TAURI) return null;
  return invoke<string | null>('get_local_voice_token');
}

/** The bearer token of the local daemon's provider setup routes. Null in browser dev mode, which can't start one. */
export async function getLocalProviderSetupToken(): Promise<string | null> {
  if (!IS_TAURI) return null;
  return invoke<string | null>('get_local_provider_setup_token');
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

export function onWorkspaceTabMenu(callback: (to: 'previous' | 'next') => void): Promise<UnlistenFn> {
  if (!IS_TAURI) return Promise.resolve(() => {});
  return listen<'previous' | 'next'>('menu:workspace-tab', ({ payload }) => callback(payload), {
    target: getCurrentWebview().label,
  });
}

/** True while the app is in front, also when a web page inside it has the keyboard. */
export async function isAppWindowFocused(): Promise<boolean> {
  return IS_TAURI && getCurrentWindow().isFocused();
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
 * Opens a file with its default application (HTML in the default browser), or a folder in the file manager.
 * Rejects, with a reason to show, unless the real file is a document, media or source file, or a plain folder, under the home folder.
 * No-op in browser dev mode.
 */
export async function openPath(path: string): Promise<void> {
  if (!IS_TAURI) return;
  await invoke<void>('open_path', { path });
}

/** Saves an exported text as a new file in the Downloads folder. */
export async function saveDownload(name: string, content: string): Promise<void> {
  await invoke<void>('save_download', { name, content });
}

/** Puts a text on the clipboard as a file. */
export async function copyFile(name: string, content: string): Promise<void> {
  await invoke<void>('copy_file', { name, content });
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

/** The shell shows no banner while its window is in front. */
export async function showBanner(...[title, body = '', opens]: Parameters<HostBridge['notify']>): Promise<boolean> {
  return IS_TAURI && invoke<boolean>('show_banner', { title, body, opens: opens ?? null });
}

export const quit: HostBridge['quit'] = {
  now: () => invoke('quit_now'),
  closeWindow: () => invoke('close_main_window'),
};

export const arrivals: HostBridge['arrivals'] = {
  take: (kind) => (IS_TAURI ? invoke('take_arrival', { kind }) : Promise.resolve(null)),
  onArrived: async (callback) =>
    IS_TAURI ? listen<keyof Arrivals>('arrival', ({ payload }) => callback(payload)) : () => {},
};

import type { Arrivals, HostBridge, UpdateStatus, DaemonMeta, DaemonTarget } from '@qlan-ro/mainframe-types';

/** Reports user activity state to the daemon sidecar. No-op in browser dev mode. */
export async function reportActivity(state: 'active' | 'idle'): Promise<void> {
  if (!IS_TAURI) return;
  await invoke('report_activity', { state });
}

/** Names the paired daemon the window works with, or null. */
export async function followPresence(daemon: Pick<DaemonTarget, 'baseUrl' | 'token'> | null): Promise<void> {
  await invoke('presence_follow', { daemon });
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

export async function liveWork(): Promise<number> {
  return invoke<number>('updater_live_work');
}

export async function installUpdate(expected: number): Promise<void> {
  if (!IS_TAURI) return;
  await invoke('updater_install', { expected });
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

export async function setSidebarMaterial(width: number, dark: boolean): Promise<void> {
  await invoke('set_sidebar_material', { width, dark });
}

export async function tunnelKeepAwake(enabled?: boolean): Promise<boolean | null> {
  if (!IS_TAURI) return null;
  return invoke<boolean | null>('tunnel_keep_awake', { enabled });
}
