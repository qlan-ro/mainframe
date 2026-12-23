import { create } from 'zustand';
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import { isTransient } from './retry';

/** The link is a secret, so it stays in memory and out of navigation state. */
export const useInvitationLink = create<{ link: string | null }>(() => ({ link: null }));

export const setInvitationLink = (link: string | null) => useInvitationLink.setState({ link });

/** Finds the link in a URL iOS opened or in pasted text. Cloud must never receive the part after the dot. */
export function findInvitationLink(text: string) {
  const parts = /mainframe:\/\/invite\/?#([\w-]{43}\.[\w-]{43})(?![\w-])/i.exec(text)?.[1];
  return parts ? `mainframe://invite#${parts}` : null;
}

const ENDED: Record<string, string> = {
  membership_ended:
    'Your access to this project ended after this link was created. Ask the project owner for a new link.',
  invitation_used: 'This invitation was already used. Ask the project owner for a new link.',
  invitation_declined: 'This invitation was declined. Ask the project owner for a new link if you want to join.',
  invitation_revoked: 'This invitation was withdrawn. Ask the project owner for a new link.',
  invitation_expired: 'This invitation expired. Ask the project owner for a new link.',
  invitation_not_found: 'This invitation doesn’t work. Check that you copied the whole link.',
  already_member: 'You already belong to this project.',
};

export type InvitationProblem = { message: string; retry: boolean };

export function invitationProblem(error: unknown): InvitationProblem {
  const code = error instanceof CloudError ? error.code : '';
  if (code === 'invitation_limit') return { message: 'Too many attempts. Try again in a minute.', retry: true };
  if (isTransient(error)) return { message: 'Couldn’t reach Mainframe Cloud. Try again.', retry: true };
  return { message: ENDED[code] ?? 'This invitation can’t be opened.', retry: false };
}
