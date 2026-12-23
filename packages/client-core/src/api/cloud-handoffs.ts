import { cloudRequester, type CloudTransport } from './cloud';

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
};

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
  const decide = (id: string, action: 'accept' | 'decline' | 'withdraw' | 'complete') =>
    request<CloudHandoffOffer>(`${base}/${key(id)}/${action}`, 'POST');
  return {
    list: () => request<CloudHandoffOffer[]>(base),
    create: ({ sourceId, recipientId, title, requestId }: NewCloudHandoffOffer) =>
      request<CloudHandoffOffer>(base, 'POST', { sourceId, recipientId, title, requestId }),
    accept: (id: string) => decide(id, 'accept'),
    decline: (id: string) => decide(id, 'decline'),
    /** The owner may take back a pending or an accepted offer. A running transfer stops. */
    withdraw: (id: string) => decide(id, 'withdraw'),
    /** The recipient confirms the move. Call it before the imported chat becomes usable: a 409 means it was withdrawn. */
    complete: (id: string) => decide(id, 'complete'),
  };
}

export type CloudHandoffsApi = ReturnType<typeof createCloudHandoffsApi>;
