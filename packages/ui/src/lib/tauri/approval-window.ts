/**
 * The commands of the approval window (src-tauri/src/credential_approval/plugin.rs). Only that window may call
 * them: from any other page Tauri refuses before they run.
 */
import { invoke } from '@tauri-apps/api/core';
import type { CredentialAccess, CredentialRequest } from '@qlan-ro/mainframe-types';

export interface ApprovalView {
  /** `host` is null for this Mac. */
  worker: { name: string; host: string | null };
  request: Omit<CredentialRequest, 'createdAt'>;
  /** The rules in force, for a request that changes them. */
  before: { hosts: string[]; access: CredentialAccess } | null;
  /** Chosen in the chat. Not part of what is signed. */
  chatTitle: string | null;
  newKeyId: string | null;
}

export interface ApprovalFailure {
  code: string;
  /** Nothing is left to approve. */
  final: boolean;
}

const command = <T>(name: string, args?: Record<string, unknown>) =>
  invoke<T>(`plugin:credential-approval|${name}`, args);

export const approvalWindow = {
  show: () => command<ApprovalView>('show'),
  openSession: () => command<void>('open_session'),
  fit: (height: number) => command<void>('fit', { height }),
  approve: (requestId: string, value: string | null, everySession = false) =>
    command<void>('approve', { requestId, value, ...(everySession ? { everySession } : {}) }),
  decline: (requestId: string) => command<void>('decline', { requestId }),
  dismiss: () => command<void>('dismiss'),
};

export function approvalFailure(error: unknown): ApprovalFailure {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string')
    return { code: error.code, final: 'final' in error && error.final === true };
  return { code: 'unknown', final: false };
}
