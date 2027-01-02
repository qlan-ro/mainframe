/** What the main window may ask about credential approvals (src-tauri/src/credential_approval/commands.rs). */
import { openSessionOn } from '@/lib/session-nav';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { CredentialRequestEnded, HostBridge } from '@qlan-ro/mainframe-types';

export const credentialApproval: NonNullable<HostBridge['credentialApproval']> = {
  check: (workerId) => invoke('credential_signer_check', { workerId }),
  open: (workerId, requestId) => invoke('credential_request_open', { workerId, requestId }),
  onEnded: async (callback) => {
    const stop = await listen<CredentialRequestEnded>('credential-approval:ended', ({ payload }) => callback(payload));
    const off = await listen<[string, string]>('credential-approval:open-session', ({ payload }) =>
      openSessionOn(...payload),
    );
    return () => {
      stop();
      off();
    };
  },
};
