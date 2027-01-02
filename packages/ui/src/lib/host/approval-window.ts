/**
 * The approval window's own door to the shell. Its page never imports `getHost()`, and no other page imports this.
 */
import type { ApprovalWindowBridge } from '@qlan-ro/mainframe-types';
import { tauriApprovalWindow } from './tauri/approval-window';

export type { ApprovalView } from '@qlan-ro/mainframe-types';

export interface ApprovalFailure {
  code: string;
  /** Nothing is left to approve. */
  final: boolean;
}

export const approvalWindow: ApprovalWindowBridge = tauriApprovalWindow;

export function approvalFailure(error: unknown): ApprovalFailure {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string')
    return { code: error.code, final: 'final' in error && error.final === true };
  return { code: 'unknown', final: false };
}
