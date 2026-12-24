import { cloudRequester, type CloudTransport } from './cloud';
import type { Grant } from './cloud-relay';
import { cloudId } from './cloud-path';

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

/** The kind of thing that keeps an accepted chat on its owner's worker. Never which file or message. */
export type HandoffHoldUp = 'busy' | 'review' | 'files' | 'size' | 'git' | 'other';
/** `waiting` until the owner's worker looked at the accepted chat. */
export type HandoffReadiness = 'waiting' | 'ready' | HandoffHoldUp;

export type NewCloudHandoffOffer = Pick<CloudHandoffOffer, 'sourceId' | 'recipientId' | 'title'> & {
  requestId: string;
};

export function createCloudHandoffsApi(transport: CloudTransport, projectId: string) {
  const request = cloudRequester(transport);
  const base = `/v1/projects/${cloudId(projectId)}/handoffs`;
  const decide = (id: string, action: 'accept' | 'decline' | 'withdraw' | 'supersede') =>
    request<CloudHandoffOffer>(`${base}/${cloudId(id)}/${action}`, 'POST');
  return {
    list: () => request<CloudHandoffOffer[]>(base),
    /**
     * How one offer ended, also after this person lost the project. Of a deleted project Cloud still knows the offers
     * somebody accepted, without their titles, and answers 410 for the others. 404 only says that this account has no
     * part in the offer, so it is no reason to drop what a worker keeps for it.
     */
    outcome: (id: string) => request<CloudHandoffOffer>(`${base}/${cloudId(id)}`),
    create: ({ sourceId, recipientId, title, requestId }: NewCloudHandoffOffer) =>
      request<CloudHandoffOffer>(base, 'POST', { sourceId, recipientId, title, requestId }),
    accept: (id: string) => decide(id, 'accept'),
    /** The recipient may still decline after accepting, until the offer is completed. */
    decline: (id: string) => decide(id, 'decline'),
    /** The owner may take back a pending or an accepted offer. A running transfer stops. */
    withdraw: (id: string) => decide(id, 'withdraw'),
    /**
     * The owner gives the chat to someone or something else. Only a pending offer makes way: 409 `handoff_accepted`
     * once the recipient accepted. Repeats safely.
     */
    supersede: (id: string) => decide(id, 'supersede'),
    /**
     * The recipient confirms the move for the worker with `publicKey`. Call it before the imported chat becomes usable:
     * a 409 means it was withdrawn, or `handoff_taken` when another of their workers has the chat.
     */
    complete: (id: string, publicKey: string) =>
      request<CloudHandoffOffer>(`${base}/${cloudId(id)}/complete`, 'POST', { publicKey }),
    /**
     * Owner: whether the offer was accepted, and the streams waiting for the worker with `publicKey`, one grant each.
     * There are none until `state` is `ready`. Poll it only while that worker answers. Each poll tells the recipient
     * that the source is online, and `state` what holds the chat up.
     */
    source: (id: string, publicKey: string, state: HandoffReadiness) =>
      request<{ accepted: boolean; grants: Grant[] }>(`${base}/${cloudId(id)}/source`, 'POST', { publicKey, state }),
    /** Recipient: opens a stream for the worker with `publicKey`. `source_offline` until the owner's worker is ready. */
    relay: (id: string, publicKey: string) => request<Grant>(`${base}/${cloudId(id)}/relay`, 'POST', { publicKey }),
    /** Whether the owner's worker polled `source` in the last 20 seconds, and what it said. */
    sourceStatus: (id: string) =>
      request<{ online: boolean; state: HandoffReadiness }>(`${base}/${cloudId(id)}/source`),
  };
}

export type CloudHandoffsApi = ReturnType<typeof createCloudHandoffsApi>;
