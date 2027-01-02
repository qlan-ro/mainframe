import { BrowserWindow, nativeTheme, screen } from 'electron';
import { join } from 'node:path';
import { APP_ORIGIN } from './address';
import { RELEASE } from './build-kind';
import { log } from './log';
import { fitted, readPlacement, savePlacement } from './placement';

/** The page's own ground in each theme, so nothing flashes before it is drawn. */
const ground = (dark: boolean) => (dark ? '#1d1d1d' : '#fafafa');
const SAVE_AFTER = 500;

export interface WindowNeeds {
  port: number;
  placementFile: string;
  /** For tests: the window stays hidden and never takes the focus. */
  quiet: boolean;
  isEnding(): boolean;
}

function create(port: number): BrowserWindow {
  return new BrowserWindow({
    show: false,
    title: 'Mainframe',
    backgroundColor: ground(nativeTheme.shouldUseDarkColors),
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 600,
    titleBarStyle: 'hidden',
    trafficLightPosition: { x: 20, y: 17 },
    webPreferences: {
      preload: join(import.meta.dirname, 'preload.cjs'),
      additionalArguments: [`--mainframe-daemon-port=${port}`],
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      nodeIntegrationInWorker: false,
      webviewTag: false,
      devTools: !RELEASE,
    },
  });
}

function restore(window: BrowserWindow, file: string): { maximized: boolean; fullscreen: boolean } {
  const saved = readPlacement(file);
  const place =
    saved &&
    fitted(
      saved.normal,
      screen.getAllDisplays().map(({ bounds }) => bounds),
    );
  if (place) window.setBounds(place);
  return { maximized: saved?.maximized ?? false, fullscreen: saved?.fullscreen ?? false };
}

function remember(window: BrowserWindow, file: string): void {
  let timer: NodeJS.Timeout | undefined;
  const save = () => {
    clearTimeout(timer);
    const placement = {
      normal: window.getNormalBounds(),
      maximized: window.isMaximized(),
      fullscreen: window.isFullScreen(),
    };
    try {
      savePlacement(file, placement);
    } catch (error) {
      log('warn', 'window', 'could not save where the window is', String(error));
    }
  };
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(save, SAVE_AFTER);
  };
  window.on('resize', soon);
  window.on('move', soon);
  window.on('enter-full-screen', soon);
  window.on('leave-full-screen', soon);
  window.on('close', save);
}

/** Hides the window. One in full screen leaves it first: macOS would keep its empty space. */
export function closeWindow(window: BrowserWindow): void {
  if (!window.isFullScreen()) return window.hide();
  window.once('leave-full-screen', () => window.hide());
  window.setFullScreen(false);
}

export function bringForward(window: BrowserWindow, quiet: boolean): void {
  if (quiet) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

export function setMaterial(window: BrowserWindow, shown: boolean, dark: boolean): void {
  window.setVibrancy(shown ? 'sidebar' : null);
  window.setBackgroundColor(shown ? '#00000000' : ground(dark));
}

export function openWindow({ port, placementFile, quiet, isEnding }: WindowNeeds): BrowserWindow {
  const window = create(port);
  const { maximized, fullscreen } = restore(window, placementFile);
  remember(window, placementFile);
  // The daemon and the agents work on. The Dock icon or a link brings the window back.
  window.on('close', (event) => {
    if (isEnding()) return;
    event.preventDefault();
    closeWindow(window);
  });
  // A page may ask to stay open. Nothing it says keeps the app from quitting.
  window.webContents.on('will-prevent-unload', (event) => event.preventDefault());
  window.webContents.on('render-process-gone', (_event, { reason }) =>
    log('error', 'window', 'the page ended', reason),
  );
  if (!quiet) {
    if (maximized) window.maximize();
    if (fullscreen) window.setFullScreen(true);
    window.show();
  }
  void window.loadURL(`${APP_ORIGIN}/index.html`).catch((error) => log('error', 'window', 'no page', String(error)));
  return window;
}
