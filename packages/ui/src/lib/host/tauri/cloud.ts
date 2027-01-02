/** Tauri commands for the Cloud session and opened invitation links (src-tauri/src/{cloud_session,app_links.rs}). */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { HostBridge } from '@qlan-ro/mainframe-types';

export const cloudSession: HostBridge['cloudSession'] = {
  get: (origin) => invoke('cloud_session_get', { origin }),
  set: (origin, session) => invoke('cloud_session_set', { origin, session }),
  delete: (origin) => invoke('cloud_session_delete', { origin }),
  lock: async () => {
    const hold = await invoke<number>('cloud_session_lock');
    return () => invoke('cloud_session_unlock', { hold });
  },
};

export const links: HostBridge['links'] = {
  take: () => invoke('take_opened_link'),
  onOpened: (callback) => listen('app-link:opened', () => callback()),
};
