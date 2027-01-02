import type { ElectronShell } from '@qlan-ro/mainframe-types';
import { ElectronAdapter } from './adapter';

declare global {
  interface Window {
    /** Only the preload of packages/app-electron sets it, and only for the app's own page. */
    mainframeShell?: ElectronShell;
  }
}

export const isElectronRuntime = () => typeof window !== 'undefined' && !!window.mainframeShell;

export function electronHost(): ElectronAdapter | null {
  const shell = typeof window === 'undefined' ? undefined : window.mainframeShell;
  return shell ? new ElectronAdapter(shell, Number(window.__MAINFRAME_BOOT_PORT__)) : null;
}
