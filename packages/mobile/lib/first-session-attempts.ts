import type { Chat } from '@qlan-ro/mainframe-types';
import type { DraftSubmission } from './send-draft-prompt';

export interface OpenedSession {
  readonly serverId: string;
  readonly chat: Chat;
  readonly assertActiveServer: () => void;
}

export type Attempt = {
  opening?: Promise<OpenedSession>;
  created?: { serverEpoch: number; chat: Chat };
  submission?: DraftSubmission & { identity: string };
};

/** Kept with the stored draft: reopening it and sending again must not start a second session. */
export const firstSessionAttempts = new Map<string, Attempt>();

/** A first send that failed left its session behind. */
export const hasFirstSession = (draftKey: string) => firstSessionAttempts.get(draftKey)?.created !== undefined;
