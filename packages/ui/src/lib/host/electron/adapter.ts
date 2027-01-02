/** HostBridge over the preload of packages/app-electron. What a later step brings refuses, or says that it is missing. */
import type { Arrivals, DaemonStatus, ElectronShell, HostBridge, PreviewHandle } from '@qlan-ro/mainframe-types';

const later = (what: string) => new Error(`${what} is not part of the Electron app yet`);
const refuse = (what: string) => (): Promise<never> => Promise.reject(later(what));
const nothingToHear = () => Promise.resolve(() => {});

/** What survives JSON, as in the log of the Tauri app. A page object could not cross to the shell at all. */
function plain(data: unknown): unknown {
  try {
    return data === undefined ? undefined : JSON.parse(JSON.stringify(data));
  } catch {
    return String(data);
  }
}

export class ElectronAdapter implements HostBridge {
  constructor(
    private readonly electron: ElectronShell,
    private readonly port: number,
  ) {}

  app: HostBridge['app'] = {
    getInfo: () => this.electron.appInfo(),
    getHomedir: async () => (await this.electron.appInfo()).homedir,
    getLocalVoiceToken: () => Promise.resolve(null),
    getLocalProviderSetupToken: () => Promise.resolve(null),
    platform: () => Promise.resolve('macos'),
  };

  shell: HostBridge['shell'] = { openExternal: (url) => this.electron.openExternal(url) };
  quit: HostBridge['quit'] = {
    now: () => this.electron.quitNow(),
    closeWindow: () => this.electron.closeWindow(),
  };
  arrivals: HostBridge['arrivals'] = {
    take: <K extends keyof Arrivals>(kind: K) => this.electron.takeArrival(kind) as Promise<Arrivals[K] | null>,
    onArrived: async (callback) => this.electron.on('arrival', callback),
  };
  links: HostBridge['links'] = {
    take: () => this.electron.takeLink(),
    onOpened: async (callback) => this.electron.on('link-opened', callback),
  };
  menu: HostBridge['menu'] = {
    onCloseTab: async (callback) => this.electron.on('close-tab', callback),
    onWorkspaceTab: async (callback) => this.electron.on('workspace-tab', callback),
  };
  isInFront = () => this.electron.isInFront();

  /** The developer started it, so there is nothing to wait for and no other owner to stay away from. */
  daemon: HostBridge['daemon'] = {
    port: () => Promise.resolve(this.port),
    status: (): Promise<DaemonStatus> => Promise.resolve('ready'),
    failure: () => Promise.resolve(null),
    owns: () => Promise.resolve(true),
    onStatus: nothingToHear,
  };

  readonly zoomsPage = true;
  setZoom(factor: number): void {
    this.electron.setZoom(factor);
  }
  setWindowTheme(theme: 'light' | 'dark' | null): void {
    this.electron.setWindowTheme(theme).catch((error) => console.warn('[host] setTheme failed', error));
  }
  setSidebarMaterial = (width: number, dark: boolean) => this.electron.setSidebarMaterial(width > 0, dark);
  log(...[level, module, message, data]: Parameters<HostBridge['log']>): void {
    this.electron
      .log({ level, module, message, data: plain(data) })
      .catch((error) => console.warn('[host] could not write to the log', error));
  }

  fs: HostBridge['fs'] = {
    showItemInFolder: refuse('Showing a file in Finder'),
    openPath: refuse('Opening a file in another app'),
    saveDownload: refuse('Saving to Downloads'),
    copyFile: refuse('Copying a file'),
  };
  terminal: HostBridge['terminal'] = { create: refuse('The terminal') };
  preview: HostBridge['preview'] = {
    mount: (): PreviewHandle => {
      throw later('A web page');
    },
    clearSession: refuse('A web page'),
  };
  cloudSession: HostBridge['cloudSession'] = {
    get: refuse('The Cloud sign-in'),
    set: refuse('The Cloud sign-in'),
    delete: refuse('The Cloud sign-in'),
    lock: refuse('The Cloud sign-in'),
  };
  updates: HostBridge['updates'] = {
    check: refuse('The updater'),
    download: refuse('The updater'),
    liveWork: refuse('The updater'),
    install: refuse('The updater'),
    onStatus: nothingToHear,
  };
  computerHelper: HostBridge['computerHelper'] = {
    status: () => Promise.resolve('unsupported'),
    onStatus: nothingToHear,
    tryAgain: refuse('Computer Use'),
    openSetup: refuse('Computer Use'),
    openPermission: refuse('Computer Use'),
  };
  daemons: HostBridge['daemons'] = {
    list: () => Promise.resolve([]),
    upsert: refuse('Pairing with another computer'),
    remove: refuse('Pairing with another computer'),
    getToken: () => Promise.resolve(null),
    setToken: refuse('Pairing with another computer'),
  };
  presence: HostBridge['presence'] = {
    reportActivity: refuse('Saying that someone is here'),
    follow: (daemon) => (daemon ? refuse('Saying that someone is here')() : Promise.resolve()),
  };
  notify = () => Promise.resolve(false);
  keepAwake = () => Promise.resolve(null);
}
