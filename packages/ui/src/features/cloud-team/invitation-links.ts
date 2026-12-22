import {
  CloudError,
  cloudRequester,
  type CloudProject,
  type CloudTransport,
} from '@qlan-ro/mainframe-client-core/api/cloud';
import { formatCloudError } from './cloud-errors';

export type InvitationLink = { id: string; expiresAt: string };
/** Cloud keeps only a hash of the link, so the URL exists in this one answer and can't be read again. */
export type CreatedInvitationLink = InvitationLink & { url: string };
export type InvitationPreview = { inviter: string; project: string; expiresAt: string };

export interface InvitationLinks {
  /** Links nobody has used yet. Only the project's owner may list, create or withdraw them. */
  list(projectId: string): Promise<InvitationLink[]>;
  create(projectId: string): Promise<CreatedInvitationLink>;
  withdraw(projectId: string, id: string): Promise<null>;
  preview(url: string): Promise<InvitationPreview>;
  accept(url: string): Promise<CloudProject>;
}

type WireInvitation = InvitationLink & { projectName: string; inviterName: string };

export function createInvitationLinks(transport: CloudTransport): InvitationLinks {
  const request = cloudRequester(transport);
  const path = (projectId: string) => `/v1/projects/${encodeURIComponent(projectId)}/invitations`;
  return {
    list: (projectId) => request<WireInvitation[]>(path(projectId)),
    create: async (projectId) => {
      const { id, expiresAt, link } = await request<WireInvitation & { link: string }>(path(projectId), 'POST', {});
      return { id, expiresAt, url: link };
    },
    withdraw: (projectId, id) => request<null>(`${path(projectId)}/${encodeURIComponent(id)}`, 'DELETE'),
    preview: async (url) => {
      const found = await request<WireInvitation>('/v1/invitations/preview', 'POST', { link: url });
      return { inviter: found.inviterName, project: found.projectName, expiresAt: found.expiresAt };
    },
    accept: (url) => request<CloudProject>('/v1/invitations/accept', 'POST', { link: url }),
  };
}

const DEAD_LINKS: Record<string, string> = {
  invitation_used: 'This link was already used. Each link works for one person.',
  invitation_expired: 'This link has expired.',
  invitation_revoked: 'This link was withdrawn.',
  invitation_declined: 'This invitation was declined.',
};

export function describeLinkError(error: unknown, inviter = 'the project’s owner'): string {
  const code = error instanceof CloudError ? error.code : '';
  if (code === 'invitation_not_found') return 'This isn’t a working invitation link. Check that you copied all of it.';
  const reason = DEAD_LINKS[code];
  return reason ? `${reason} Ask ${inviter} for a new one.` : formatCloudError(error, 'Couldn’t check this link.');
}
