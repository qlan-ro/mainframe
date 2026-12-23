import { cloudRequester, type CloudTransport } from './cloud';
import type { Grant } from './cloud-relay';

export type HandoffStatus = 'pending' | 'accepted' | 'completed' | 'declined' | 'withdrawn' | 'expired';

/** A chat offered to another member. The conversation and files stay on the owner's worker. */
export type CloudHandoffOffer = {
  id: string;
  projectId: string;
  ownerId: string;
  recipientId: string;
  /** Names the chat to its own worker without exposing the chat ID. */
  sourceId: string;
  title: string;
  status: HandoffStatus;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
  /** The recipient's worker that has the chat now. Null until then, and for offers completed before Cloud kept it. */
  completedKey: string | null;
};

/** Someone can still act on it. */
export const isOpenOffer = ({ status }: Pick<CloudHandoffOffer, 'status'>) =>
  status === 'pending' || status === 'accepted';

export type NewCloudHandoffOffer = Pick<CloudHandoffOffer, 'sourceId' | 'recipientId' | 'title'> & {
  requestId: string;
};

function key(id: string) {
  if (!id || id === '.' || id === '..') throw new Error('Missing or invalid Cloud ID.');
  return encodeURIComponent(id);
}

export function createCloudHandoffsApi(transport: CloudTransport, projectId: string) {
  const request = cloudRequester(transport);
  const base = `/v1/projects/${key(projectId)}/handoffs`;
  const decide = (id: string, action: 'accept' | 'decline' | 'withdraw') =>
    request<CloudHandoffOffer>(`${base}/${key(id)}/${action}`, 'POST');
  return {
    list: () => request<CloudHandoffOffer[]>(base),
    /**
     * How one offer ended, also after this person lost the project. 410 when the project is deleted. 404 only says
     * that this account has no part in the offer, so it is no reason to drop what a worker keeps for it.
     */
    outcome: (id: string) => request<CloudHandoffOffer>(`${base}/${key(id)}`),
    create: ({ sourceId, recipientId, title, requestId }: NewCloudHandoffOffer) =>
      request<CloudHandoffOffer>(base, 'POST', { sourceId, recipientId, title, requestId }),
    accept: (id: string) => decide(id, 'accept'),
    /** The recipient may still decline after accepting, until the offer is completed. */
    decline: (id: string) => decide(id, 'decline'),
    /** The owner may take back a pending or an accepted offer. A running transfer stops. */
    withdraw: (id: string) => decide(id, 'withdraw'),
    /**
     * The recipient confirms the move for the worker with `publicKey`. Call it before the imported chat becomes usable:
     * a 409 means it was withdrawn, or `handoff_taken` when another of their workers has the chat.
     */
    complete: (id: string, publicKey: string) =>
      request<CloudHandoffOffer>(`${base}/${key(id)}/complete`, 'POST', { publicKey }),
    /**
     * Owner: the streams waiting for the worker with `publicKey`, one grant each, empty before the offer is accepted.
     * Poll it only while that worker answers. Each poll tells the recipient that the source is online.
     */
    source: (id: string, publicKey: string) => request<Grant[]>(`${base}/${key(id)}/source`, 'POST', { publicKey }),
    /** Recipient: opens a stream for the worker with `publicKey`. `source_offline` until the owner's worker polled. */
    relay: (id: string, publicKey: string) => request<Grant>(`${base}/${key(id)}/relay`, 'POST', { publicKey }),
    /** Whether the owner's worker polled `source` in the last 20 seconds. */
    sourceStatus: (id: string) => request<{ online: boolean }>(`${base}/${key(id)}/source`),
  };
}

export type CloudHandoffsApi = ReturnType<typeof createCloudHandoffsApi>;
