/**
 * host/host-bridge.ts
 *
 * The canonical, type-only renderer→host contract, with one adapter per host. Events are
 * subscription functions returning an Unsubscribe, so the transport stays inside the adapter.
 */

export type Unsubscribe = () => void;

import type { Arrivals } from './arrivals.js';
import type { Platform, DaemonStatus, LogLevel, UpdateStatus, PresenceState } from './host-contract.js';
import type { AppInfoSchema } from './host-contract.js';
import type { z } from 'zod';
import type { DaemonMeta, DaemonTarget } from './daemon-target.js';
import type { ComputerPermission } from '../computer.js';
import type { PreviewHandle, PreviewOpts } from './web-page.js';
export type { Platform, DaemonStatus, LogLevel, UpdateStatus, PresenceState } from './host-contract.js';
export type { DaemonMeta } from './daemon-target.js';
export type * from './web-page.js';

export type AppInfo = z.infer<typeof AppInfoSchema>;

export interface TerminalOpts {
  id: string;
  cwd: string;
  cols: number;
  rows: number;
}

export interface TerminalHandlers {
  onData: (bytes: Uint8Array) => void;
  onExit: (code: number | null) => void;
}

export interface TerminalHandle {
  write(data: string): Promise<void>;
  resize(cols: number, rows: number): Promise<void>;
  kill(): Promise<void>;
}

export type WorkerProvider = 'claude' | 'codex';

/** A provider CLI on a personal worker. `account` is read from the CLI's exit status only. */
export interface WorkerProviderStatus {
  provider: WorkerProvider;
  installed: boolean;
  version: string | null;
  account: 'signed-in' | 'signed-out' | 'unknown';
}

/**
 * Whether a worker comes back when its server restarts. `needs-linger`: an administrator has to run
 * `loginctl enable-linger` for that login. `unsupported`: the server has no systemd user services for it.
 */
export type WorkerAfterReboot = 'automatic' | 'needs-linger' | 'unsupported';

interface ForwardedWorker {
  workerId: string;
  label: string;
  baseUrl: string;
  afterReboot?: WorkerAfterReboot;
}

/** The Cloud records of the owner's workspace on a project worker. */
export interface WorkerWorkspace {
  projectId: string;
  workerId: string;
  workspaceId: string;
  cloudUrl: string;
}

/** A request the approval window is done with. `closed`: nobody decided, so it still waits. */
export interface CredentialRequestEnded {
  /** `local`, or the id of a paired worker. */
  workerId: string;
  requestId: string;
  outcome: 'approved' | 'declined' | 'expired' | 'failed' | 'closed';
}

/**
 * What the desktop app knows of the Computer Use helper it starts. `unsupported`: not a Mac, not the
 * desktop app, or the daemon isn't its own. `failed`: it kept ending, so it stays closed.
 */
export type ComputerHelperStatus = 'unsupported' | 'off' | 'missing' | 'starting' | 'running' | 'failed';

export interface HostBridge {
  /** The Computer Use helper on this Mac. The daemon's `ComputerHost` says how it stands with that helper. */
  computerHelper: {
    status(): Promise<ComputerHelperStatus>;
    onStatus(callback: (status: ComputerHelperStatus) => void): Promise<Unsubscribe>;
    /** Starts a `failed` helper again. */
    tryAgain(): Promise<void>;
    /** Shows the helper's own window, which says what macOS still has to allow. */
    openSetup(): Promise<void>;
    /** Opens that permission's page in System Settings. */
    openPermission(permission: Exclude<ComputerPermission, 'unknown'>): Promise<void>;
  };
  /**
   * Credential changes are approved in a window of the Mac app that this page cannot reach. It can only
   * ask for that window. Rejections are `{ code, message }`.
   */
  credentialApproval?: {
    /** Resolves once this Mac's key controls the worker, and gives a worker without a key this one. */
    check(workerId: string): Promise<void>;
    /** Resolves once the window shows the request. */
    open(workerId: string, requestId: string): Promise<void>;
    onEnded(callback: (ended: CredentialRequestEnded) => void): Promise<Unsubscribe>;
  };
  /** Workers this computer installs over SSH, one retryable step at a time. */
  personalWorkers?: {
    /** `projectWorker` is the public ID of a project worker: 32 hex characters chosen here. */
    checkServer(
      target: string,
      label?: string,
      projectWorker?: string,
    ): Promise<{ workerId: string; label: string; installed: boolean }>;
    install(workerId: string): Promise<void>;
    /** `cloudUrl` is remembered. A worker that already runs learns it when it starts again. */
    start(workerId: string, cloudUrl?: string): Promise<ForwardedWorker & { pairingCode: string }>;
    /** Without `workspace`, starts the one saved before, for example after the server restarted. */
    startWorkspace(
      workerId: string,
      workspace?: WorkerWorkspace,
    ): Promise<{ gatewayPort: number; afterReboot?: WorkerAfterReboot }>;
    /** Ends the worker on its server and removes its restart units and keys. Its data stays. */
    stop?(workerId: string): Promise<void>;
    list(): Promise<
      Array<
        Omit<ForwardedWorker, 'baseUrl' | 'afterReboot'> & {
          target: string;
          /** The release this Mac installed there last. */
          version?: string | null;
          baseUrl: string | null;
          cloudWorkerId?: string;
        }
      >
    >;
    reconnect(workerId: string, cloudUrl?: string): Promise<ForwardedWorker>;
    disconnect(workerId: string): Promise<void>;
    onDisconnected(callback: (workerId: string) => void): Promise<Unsubscribe>;
    providers(workerId: string): Promise<WorkerProviderStatus[]>;
    installProvider(workerId: string, provider: WorkerProvider): Promise<WorkerProviderStatus>;
    /** A terminal running only the CLI's own sign-in on the worker, for the person to complete. */
    signIn(
      workerId: string,
      provider: WorkerProvider,
      opts: Omit<TerminalOpts, 'cwd'>,
      handlers: TerminalHandlers,
    ): Promise<TerminalHandle>;
  };
  /** The Cloud session in the system keychain. A read that fails rejects; `null` means none is saved. */
  cloudSession: {
    get(origin: string): Promise<string | null>;
    set(origin: string, session: string): Promise<void>;
    delete(origin: string): Promise<void>;
    /** Waits for every other running instance of the app, and returns the release. */
    lock(): Promise<() => Promise<void>>;
  };
  /** Invitation links the system opened the app with. Each is handed over once. */
  links: {
    take(): Promise<string | null>;
    onOpened(callback: () => void): Promise<Unsubscribe>;
  };
  app: {
    getInfo(): Promise<AppInfo>;
    getHomedir(): Promise<string>;
    /** The token this computer's daemon asks for before it serves voice. Null outside the app's own window. */
    getLocalVoiceToken(): Promise<string | null>;
    /** The token this computer's daemon asks for before it installs or signs in a provider. Null outside the app's own window. */
    getLocalProviderSetupToken(): Promise<string | null>;
    platform(): Promise<Platform>;
  };
  fs: {
    readFileBase64(path: string): Promise<string | null>;
    showItemInFolder(path: string): Promise<void>;
    /** Open a file with its default application (e.g. HTML in the browser), or a folder in the file manager. */
    openPath(path: string): Promise<void>;
    /** Save an exported text as a new file in the Downloads folder. */
    saveDownload(name: string, content: string): Promise<void>;
    /** Put a text on the clipboard as a file. Works on a Mac only. */
    copyFile(name: string, content: string): Promise<void>;
  };
  shell: {
    openExternal(url: string): Promise<void>;
  };
  /** A banner of the system, unless Mainframe is in front. A press on it arrives as a `banner` with `opens`. False when none was shown. */
  notify(title: string, body?: string, opens?: Arrivals['banner']): Promise<boolean>;
  /** Quits at once, or closes only the window while the agents work on. */
  quit: { now(): Promise<void>; closeWindow(): Promise<void> };
  /** What the system or the shell hands the window. Each is kept until it is taken, once. */
  arrivals: {
    take<K extends keyof Arrivals>(kind: K): Promise<Arrivals[K] | null>;
    onArrived(callback: (kind: keyof Arrivals) => void): Promise<Unsubscribe>;
  };
  /** Menu items the system handles before the page sees the key. */
  menu: {
    onCloseTab(callback: () => void): Promise<Unsubscribe>;
    onWorkspaceTab(callback: (to: 'previous' | 'next') => void): Promise<Unsubscribe>;
  };
  /** True while the app is in front, also when a web page inside it has the keyboard. */
  isInFront(): Promise<boolean>;
  /** Whether this Mac stays awake while the tunnel runs. Saves `enabled` when given. Null where the shell can't do it. */
  keepAwake(enabled?: boolean): Promise<boolean | null>;
  terminal: {
    create(opts: TerminalOpts, handlers: TerminalHandlers): Promise<TerminalHandle>;
  };
  /** Native views for the Tauri page view. Everyone else shows a page with `PageView`. */
  preview: {
    mount(container: HTMLElement, url: string, opts?: PreviewOpts): PreviewHandle;
    clearSession(projectId: string): Promise<void>;
  };
  daemon: {
    port(): Promise<number>;
    status(): Promise<DaemonStatus>;
    /** Why this computer's daemon last went down, in words for a person. Null once it runs steadily. */
    failure(): Promise<string | null>;
    /** Whether the daemon with this process id is the app's own. Another account's can hold the port. */
    owns(pid: number): Promise<boolean>;
    onStatus(cb: (status: DaemonStatus) => void): Promise<Unsubscribe>;
  };
  updates: {
    check(): Promise<UpdateStatus>;
    download(): Promise<void>;
    liveWork(): Promise<number>;
    install(expected: number): Promise<void>;
    onStatus(cb: (s: UpdateStatus) => void): Promise<Unsubscribe>;
  };
  presence: {
    reportActivity(state: PresenceState): Promise<void>;
    /** Name the paired daemon the window works with, or null. The shell tells it when someone is here. */
    follow(daemon: Pick<DaemonTarget, 'baseUrl' | 'token'> | null): Promise<void>;
  };
  daemons: {
    list(): Promise<DaemonMeta[]>;
    upsert(meta: DaemonMeta): Promise<void>;
    remove(id: string): Promise<void>;
    getToken(id: string): Promise<string | null>;
    setToken(id: string, token: string): Promise<void>;
  };
  log(level: LogLevel, module: string, message: string, data?: unknown): void;
  /**
   * Set the renderer's page-zoom factor (the UI Scale setting). Native page zoom
   * per shell — Tauri: `webview.setZoom`; Electron: `webFrame.setZoomFactor`;
   * browser/fake: no-op. Page zoom reinterprets the viewport, so the 100vh shell
   * never overflows (unlike the CSS `zoom` property).
   */
  setZoom(factor: number): void;
  /** False where `setZoom` does nothing. */
  readonly zoomsPage: boolean;
  /** Puts the system's sidebar material behind the window's first `width` pixels, or removes it with 0. Absent where there is none. */
  setSidebarMaterial?(width: number, dark: boolean): Promise<void>;
  /**
   * Sync the native window appearance with the app's rendered theme, or follow
   * the OS (`null`). macOS draws inactive title-bar controls (traffic lights)
   * for the WINDOW's appearance; with an overlay title bar their backdrop is
   * the web content, so a mismatch (dark window appearance over a light theme,
   * or vice versa) renders them invisible when the window is not focused.
   * Tauri: `window.setTheme`; browser/fake: no-op.
   */
  setWindowTheme(theme: 'light' | 'dark' | null): void;
  /** Tauri installs the window-drag listener here; Electron is a CSS no-op. */
  init?(): void;
}
