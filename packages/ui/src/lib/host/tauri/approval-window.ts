/** The commands are in src-tauri/src/credential_approval/plugin.rs. Tauri refuses them to any other window. */
import { invoke } from '@tauri-apps/api/core';
import type { ApprovalView, ApprovalWindowBridge } from '@qlan-ro/mainframe-types';

const command = <T>(name: string, args?: Record<string, unknown>) =>
  invoke<T>(`plugin:credential-approval|${name}`, args);

export const tauriApprovalWindow: ApprovalWindowBridge = {
  show: () => command<ApprovalView>('show'),
  openSession: () => command<void>('open_session'),
  fit: (height) => command<void>('fit', { height }),
  approve: (requestId, value, everySession = false) =>
    command<void>('approve', { requestId, value, ...(everySession ? { everySession } : {}) }),
  decline: (requestId) => command<void>('decline', { requestId }),
  dismiss: () => command<void>('dismiss'),
};
