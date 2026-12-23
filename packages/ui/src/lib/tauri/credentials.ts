/** What the main window may ask about credential approvals (src-tauri/src/credential_approval/commands.rs). */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { CredentialRequestEnded, HostBridge } from '@qlan-ro/mainframe-types';

export const credentialApproval: NonNullable<HostBridge['credentialApproval']> = {
  check: (workerId) => invoke('credential_signer_check', { workerId }),
  open: (workerId, requestId) => invoke('credential_request_open', { workerId, requestId }),
  onEnded: (callback) =>
    listen<CredentialRequestEnded>('credential-approval:ended', ({ payload }) => callback(payload)),
};
