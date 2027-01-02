/** The Computer Use helper on this Mac (src-tauri/src/computer_helper). */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { ComputerHelperStatus, HostBridge } from '@qlan-ro/mainframe-types';

export const computerHelper: HostBridge['computerHelper'] = {
  status: () => invoke('computer_helper_status'),
  onStatus: (callback) => listen<ComputerHelperStatus>('computer-helper:status', ({ payload }) => callback(payload)),
  tryAgain: () => invoke('computer_helper_try_again'),
  openSetup: () => invoke('computer_helper_open_setup'),
  openPermission: (permission) => invoke('computer_helper_open_permission', { permission }),
};
