/** What the window for approving a credential change asks of the shell. It is kept apart from `HostBridge`. */
import type { CredentialAccess, CredentialRequest } from '../credential.js';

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

export interface ApprovalWindowBridge {
  show(): Promise<ApprovalView>;
  /** Shows the chat that asked, in the main window. */
  openSession(): Promise<void>;
  fit(height: number): Promise<void>;
  approve(requestId: string, value: string | null, everySession?: boolean): Promise<void>;
  decline(requestId: string): Promise<void>;
  /** Closes the window. The request keeps waiting. */
  dismiss(): Promise<void>;
}
