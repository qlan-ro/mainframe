import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import { KeyChanged } from '../cloud/relay-device';
import { formatCloudError } from './cloud-errors';

const DEAD_LINKS: Record<string, string> = {
  invitation_used: 'This link was already used. Each link works for one person.',
  invitation_expired: 'This link has expired.',
  invitation_revoked: 'This link was withdrawn.',
  membership_ended: 'This link is from before your access to the project ended, so it no longer works for you.',
  invitation_declined: 'This invitation was declined.',
};

export function describeLinkError(error: unknown, inviter = 'the project’s owner'): string {
  if (error instanceof KeyChanged)
    return `This link doesn’t match the computer it should come from, so you haven’t joined. Ask ${inviter} to send you a new one directly.`;
  const code = error instanceof CloudError ? error.code : '';
  if (code === 'invitation_not_found') return 'This isn’t a working invitation link. Check that you copied all of it.';
  const reason = DEAD_LINKS[code];
  return reason ? `${reason} Ask ${inviter} for a new one.` : formatCloudError(error, 'Couldn’t check this link.');
}
