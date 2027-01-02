import { contextBridge, ipcRenderer, webFrame, type IpcRendererEvent } from 'electron';
import type { ElectronEvents, ElectronShell } from '@qlan-ro/mainframe-types';
import { isAppAddress } from '../main/address';

const PORT_OPTION = '--mainframe-daemon-port=';
const EVENTS: readonly (keyof ElectronEvents)[] = ['arrival', 'link-opened', 'close-tab', 'workspace-tab'];

/** Electron puts the name of the channel before every message. A person reads these. */
const WRAPPED = /^Error invoking remote method '[^']*': (Error: )?/;

const ask =
  <A extends unknown[], T>(channel: string) =>
  (...args: A): Promise<T> =>
    ipcRenderer.invoke(channel, ...args).catch((error: Error) => {
      throw new Error(error.message.replace(WRAPPED, ''));
    });

/** Every call by name, so the page reaches no other channel. */
const shell: ElectronShell = {
  appInfo: ask('app-info'),
  openExternal: ask('open-external'),
  isInFront: ask('in-front'),
  setWindowTheme: ask('window-theme'),
  setSidebarMaterial: ask('sidebar-material'),
  setZoom: (factor) => webFrame.setZoomFactor(factor),
  closeWindow: ask('close-window'),
  quitNow: ask('quit-now'),
  takeArrival: ask('take-arrival'),
  takeLink: ask('take-link'),
  log: ask('log'),
  on: (event, callback) => {
    if (!EVENTS.includes(event)) throw new Error('No such event');
    const listener = (_event: IpcRendererEvent, ...args: unknown[]) => callback(...(args as never));
    ipcRenderer.on(event, listener);
    return () => void ipcRenderer.removeListener(event, listener);
  },
};

/** A click on a link for a new window opens it in the browser, as Tauri's opener does. */
function openLinksOutside(event: MouseEvent): void {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.altKey) return;
  const link = event.composedPath().find((each) => each instanceof HTMLAnchorElement);
  if (!link?.href || (link.target !== '_blank' && !event.ctrlKey && !event.shiftKey)) return;
  if (!['http:', 'https:', 'mailto:', 'tel:'].includes(link.protocol)) return;
  event.preventDefault();
  shell.openExternal(link.href).catch((error: unknown) => console.warn('[shell] could not open a link', error));
}

if (process.isMainFrame && isAppAddress(location.href)) {
  const port = process.argv.find((option) => option.startsWith(PORT_OPTION))?.slice(PORT_OPTION.length);
  contextBridge.exposeInMainWorld('__MAINFRAME_BOOT_PORT__', Number(port));
  contextBridge.exposeInMainWorld('mainframeShell', shell);
  window.addEventListener('click', openLinksOutside);
}
