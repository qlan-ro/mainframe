/**
 * FakeHostBridge — an in-memory HostBridge used by renderer tests AND the
 * browser/dev third mode (when not running inside a Tauri webview).
 *
 * Default return values are what a plain browser can do. Pass `overrides` to substitute return values per method in tests.
 * Terminal/preview throw — there is no real PTY/webview backend in a browser.
 */
import type {
  HostBridge,
  AppInfo,
  Platform,
  LogLevel,
  DaemonStatus,
  DaemonMeta,
  DaemonTarget,
  TerminalHandle,
  Unsubscribe,
  UpdateStatus,
  PresenceState,
} from '@qlan-ro/mainframe-types';

const DEV_DAEMON_PORT = Number((import.meta.env as Record<string, string | undefined>).VITE_DAEMON_PORT) || undefined;

export interface FakeHostOverrides {
  app?: {
    getInfo?: AppInfo;
    getHomedir?: string;
    getLocalVoiceToken?: string | null;
    getLocalProviderSetupToken?: string | null;
    platform?: Platform;
  };
  fs?: {
    readFileBase64?: string | null;
  };
  daemon?: {
    port?: number;
    status?: DaemonStatus;
  };
  updates?: {
    status?: UpdateStatus;
  };
}

const DEFAULT_APP_INFO: AppInfo = { version: 'dev', author: 'mainframe', homedir: '' };

function notSupported(name: string): Promise<never> {
  return Promise.reject(new Error(`${name} is not available in browser/dev mode (no host)`));
}

export class FakeHostBridge implements HostBridge {
  constructor(private readonly overrides: FakeHostOverrides = {}) {}

  private readonly _daemonsMeta = new Map<string, DaemonMeta>();
  private readonly _daemonsTokens = new Map<string, string>();
  private readonly _cloudSessions = new Map<string, string>();

  cloudSession: HostBridge['cloudSession'] = {
    get: (origin) => Promise.resolve(this._cloudSessions.get(origin) ?? null),
    set: (origin, session) => {
      this._cloudSessions.set(origin, session);
      return Promise.resolve();
    },
    delete: (origin) => {
      this._cloudSessions.delete(origin);
      return Promise.resolve();
    },
    lock: async () => {
      const before = this._cloudLock;
      let release = () => {};
      this._cloudLock = new Promise((done) => (release = done));
      await before;
      return async () => release();
    },
  };
  private _cloudLock: Promise<void> = Promise.resolve();

  links: HostBridge['links'] = {
    take: () => Promise.resolve(null),
    onOpened: () => Promise.resolve(() => {}),
  };

  computerHelper: HostBridge['computerHelper'] = {
    status: () => Promise.resolve('unsupported'),
    onStatus: () => Promise.resolve(() => {}),
    tryAgain: () => notSupported('computerHelper.tryAgain'),
    openSetup: () => notSupported('computerHelper.openSetup'),
    openPermission: () => notSupported('computerHelper.openPermission'),
  };

  app = {
    getInfo: (): Promise<AppInfo> => Promise.resolve(this.overrides.app?.getInfo ?? DEFAULT_APP_INFO),
    getHomedir: (): Promise<string> => Promise.resolve(this.overrides.app?.getHomedir ?? ''),
    getLocalVoiceToken: (): Promise<string | null> => Promise.resolve(this.overrides.app?.getLocalVoiceToken ?? null),
    getLocalProviderSetupToken: (): Promise<string | null> =>
      Promise.resolve(this.overrides.app?.getLocalProviderSetupToken ?? null),
    platform: (): Promise<Platform> => Promise.resolve(this.overrides.app?.platform ?? 'browser'),
  };

  fs = {
    readFileBase64: (_path: string): Promise<string | null> =>
      Promise.resolve(this.overrides.fs?.readFileBase64 ?? null),
    showItemInFolder: (_path: string): Promise<void> => Promise.resolve(),
    openPath: (_path: string): Promise<void> => Promise.resolve(),
    copyFile: (_name: string, _content: string): Promise<void> => Promise.resolve(),
    saveDownload: async (name: string, content: string): Promise<void> => {
      const url = URL.createObjectURL(new Blob([content], { type: 'text/markdown' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 40_000);
    },
  };

  shell = {
    openExternal: (url: string): Promise<void> => {
      window.open(url, '_blank', 'noopener,noreferrer');
      return Promise.resolve();
    },
  };

  notify(..._banner: Parameters<HostBridge['notify']>): Promise<boolean> {
    return Promise.resolve(false);
  }

  quit: HostBridge['quit'] = { now: () => Promise.resolve(), closeWindow: () => Promise.resolve() };

  arrivals: HostBridge['arrivals'] = {
    take: () => Promise.resolve(null),
    onArrived: () => Promise.resolve(() => {}),
  };

  menu: HostBridge['menu'] = {
    onCloseTab: () => Promise.resolve(() => {}),
    onWorkspaceTab: () => Promise.resolve(() => {}),
  };

  isInFront = (): Promise<boolean> => Promise.resolve(false);
  keepAwake = (_enabled?: boolean): Promise<boolean | null> => Promise.resolve(null);

  readonly zoomsPage: boolean = false;

  setZoom(_factor: number): void {
    /* no-op in browser/dev — page zoom is a native-shell capability */
  }

  setWindowTheme(_theme: 'light' | 'dark' | null): void {
    /* no-op in browser/dev — window appearance is a native-shell capability */
  }

  terminal = {
    create: (): Promise<TerminalHandle> => notSupported('terminal.create'),
  };

  preview = {
    mount: (): import('@qlan-ro/mainframe-types').PreviewHandle => ({
      setVisible: () => {},
      compositesAboveDom: true,
      navigate: () => Promise.resolve(),
      capture: () => Promise.reject(new Error('preview.capture is not available in browser/dev mode')),
      startInspect: () => Promise.resolve(),
      onInspect: () => () => {},
      onRegionSelect: () => () => {},
      onNavigate: () => () => {},
      refit: () => {},
      setDevice: () => {},
      destroy: () => {},
    }),
    clearSession: (): Promise<void> => Promise.resolve(),
  };

  daemon = {
    port: (): Promise<number> => {
      const port = this.overrides.daemon?.port ?? DEV_DAEMON_PORT;
      if (port == null) {
        return Promise.reject(new Error('No host and VITE_DAEMON_PORT is not set (browser dev mode)'));
      }
      return Promise.resolve(port);
    },
    status: (): Promise<DaemonStatus> => Promise.resolve(this.overrides.daemon?.status ?? 'ready'),
    failure: (): Promise<string | null> => Promise.resolve(null),
    owns: (_pid: number): Promise<boolean> => Promise.resolve(true),
    onStatus: (cb: (status: DaemonStatus) => void): Promise<Unsubscribe> => {
      cb(this.overrides.daemon?.status ?? 'ready');
      return Promise.resolve(() => {});
    },
  };

  updates = {
    check: (): Promise<UpdateStatus> => Promise.resolve(this.overrides.updates?.status ?? { state: 'not-available' }),
    download: (): Promise<void> => Promise.resolve(),
    liveWork: async () => 0,
    install: async (_expected: number) => {},
    onStatus: (cb: (s: UpdateStatus) => void): Promise<Unsubscribe> => {
      cb(this.overrides.updates?.status ?? { state: 'not-available' });
      return Promise.resolve(() => {});
    },
  };

  presence = {
    reportActivity: (_state: PresenceState): Promise<void> => Promise.resolve(),
    follow: (_daemon: Pick<DaemonTarget, 'baseUrl' | 'token'> | null): Promise<void> => Promise.resolve(),
  };

  daemons = {
    list: (): Promise<DaemonMeta[]> => Promise.resolve([...this._daemonsMeta.values()]),
    upsert: (meta: DaemonMeta): Promise<void> => {
      this._daemonsMeta.set(meta.id, meta);
      return Promise.resolve();
    },
    remove: (id: string): Promise<void> => {
      this._daemonsMeta.delete(id);
      this._daemonsTokens.delete(id);
      return Promise.resolve();
    },
    getToken: (id: string): Promise<string | null> => Promise.resolve(this._daemonsTokens.get(id) ?? null),
    setToken: (id: string, token: string): Promise<void> => {
      this._daemonsTokens.set(id, token);
      return Promise.resolve();
    },
  };

  log(level: LogLevel, module: string, message: string, data?: unknown): void {
    const fn = console[level] ?? console.log;
    if (data !== undefined) fn(`[${module}] ${message}`, data);
    else fn(`[${module}] ${message}`);
  }
}
