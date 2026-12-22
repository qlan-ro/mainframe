export type HandoffStatus = 'pending' | 'accepted' | 'completed' | 'declined' | 'withdrawn';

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
  decidedAt: string | null;
};

export type NewCloudHandoffOffer = Pick<CloudHandoffOffer, 'sourceId' | 'recipientId' | 'title'> & {
  requestId: string;
};
