import type { CredentialAccess, CredentialGrantDuration } from '@qlan-ro/mainframe-types';
import type { ApprovalView } from '@/lib/tauri/approval-window';

export const ACCESS: Record<CredentialAccess, { name: string; text: string }> = {
  read: { name: 'Read only', text: 'GET and HEAD requests to' },
  read_write: { name: 'Read and write', text: 'Includes changes and deletions on' },
};

/** The worker inside a sentence. */
export const workerText = ({ name, host }: ApprovalView['worker']) => (host === null ? 'this Mac' : name);

/** How long a grant holds, in the words of who gets it. `bot` is its name; a session has none. */
export function durationText(duration: CredentialGrantDuration, bot?: string): string {
  const here = bot === undefined ? 'session' : 'chat';
  switch (duration) {
    case 'once':
      return `One request in this ${here}. Then it has to ask again.`;
    case 'chat':
      return `Every request in this ${here}, until you remove it.`;
    case 'always':
      return bot === undefined ? 'Every session, until you remove it.' : `Every chat with ${bot}, until you remove it.`;
  }
}

/** The first 32 of 64 digits in groups: enough to compare two screens by eye. */
export const shortKey = (keyId: string) => keyId.slice(0, 32).replace(/(.{4})(?=.)/g, '$1 ');
