import { Menu, type BrowserWindow, type MenuItemConstructorOptions } from 'electron';
import type { ElectronEvents } from '@qlan-ro/mainframe-types';

export type Tell = <K extends keyof ElectronEvents>(event: K, ...args: ElectronEvents[K]) => void;

/** The entries and keys of the Tauri app. Updates come with the updater. */
export function menuTemplate(tell: Tell): MenuItemConstructorOptions[] {
  return [
    {
      label: 'Mainframe',
      submenu: [
        { role: 'about', label: 'About Mainframe' },
        { label: 'Check for Updates…', enabled: false },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide', label: 'Hide Mainframe' },
        { role: 'hideOthers' },
        { type: 'separator' },
        { role: 'quit', label: 'Quit Mainframe' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { label: 'Previous Session', accelerator: 'CmdOrCtrl+W', click: () => tell('close-tab') },
        { type: 'separator' },
        {
          label: 'Previous Workspace Tab',
          accelerator: 'CmdOrCtrl+Shift+[',
          click: () => tell('workspace-tab', 'previous'),
        },
        { label: 'Next Workspace Tab', accelerator: 'CmdOrCtrl+Shift+]', click: () => tell('workspace-tab', 'next') },
      ],
    },
  ];
}

export function installMenu(window: BrowserWindow): void {
  // Like today, a key does nothing while the window is closed or another one is in front.
  const tell: Tell = (event, ...args) => {
    if (window.isFocused()) window.webContents.send(event, ...args);
  };
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate(tell)));
}
