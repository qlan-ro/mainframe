import type { CredentialAccess, CredentialGrantDuration } from '@qlan-ro/mainframe-types';
import type { ApprovalView } from '@/lib/tauri/approval-window';

export const ACCESS: Record<CredentialAccess, { name: string; text: string }> = {
  read: { name: 'Read only', text: 'GET and HEAD requests to:' },
  read_write: { name: 'Read and write', text: 'Every request, also ones that change or delete, to:' },
};

/** The worker inside a sentence. */
export const workerText = ({ name, host }: ApprovalView['worker']) => (host === null ? 'this Mac' : name);

/** How long a grant holds, in the words of who gets it. `name` is the bot's. */
export function durationText(duration: CredentialGrantDuration, name: string): string {
  switch (duration) {
    case 'once':
      return 'One request in this chat. Then it has to ask again.';
    case 'chat':
      return 'Every request in this chat, until you remove it.';
    case 'always':
      return `Every chat with ${name}, until you remove it.`;
  }
}

/** The first 32 of 64 digits in groups: enough to compare two screens by eye. */
export const shortKey = (keyId: string) => keyId.slice(0, 32).replace(/(.{4})(?=.)/g, '$1 ');
