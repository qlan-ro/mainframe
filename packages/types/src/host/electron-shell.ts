/** What the Electron preload gives the app's own page as `window.mainframeShell`. */
import type { z } from 'zod';
import type { Arrivals } from './arrivals.js';
import type { AppInfo, Unsubscribe } from './host-bridge.js';
import type { LogRecordSchema } from './host-contract.js';

export interface ElectronEvents {
  arrival: [kind: keyof Arrivals];
  'link-opened': [];
  'close-tab': [];
  'workspace-tab': [to: 'previous' | 'next'];
}

export interface ElectronShell {
  appInfo(): Promise<AppInfo>;
  openExternal(url: string): Promise<void>;
  isInFront(): Promise<boolean>;
  setWindowTheme(theme: 'light' | 'dark' | null): Promise<void>;
  /** The system's material lies behind the whole window. The page decides where it shows. */
  setSidebarMaterial(shown: boolean, dark: boolean): Promise<void>;
  setZoom(factor: number): void;
  closeWindow(): Promise<void>;
  quitNow(): Promise<void>;
  takeArrival(kind: keyof Arrivals): Promise<unknown>;
  takeLink(): Promise<string | null>;
  log(record: z.infer<typeof LogRecordSchema>): Promise<void>;
  on<K extends keyof ElectronEvents>(event: K, callback: (...args: ElectronEvents[K]) => void): Unsubscribe;
}
