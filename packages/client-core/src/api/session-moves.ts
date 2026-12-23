import type { Chat, MoveRequest, PrivateForkRow } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

type Listing<T> = { total: number; items: T[] };
type Change = { kind: 'added' | 'modified' | 'deleted' | 'typeChanged'; path: string };
export type DestinationAdvert = { objectFormat: string; tips: string[] };
export type MoveLink = { moveId: string; workerId: string; projectId: string; fingerprint: string };
type Manifest = {
  version: number;
  objectFormat: string;
  base: string;
  head: string;
  indexTree: string;
  worktreeTree: string;
  indexCommit: string;
  worktreeCommit: string;
  fingerprint: string;
};
export interface MoveReview {
  updatedAt: string;
  git: {
    manifest: Manifest;
    branch: string | null;
    commits: Listing<{ sha: string; subject: string }>;
    staged: Listing<Change>;
    unstaged: Listing<Change>;
    ignored: Listing<string>;
    payloadBytes: number;
  };
}
export type MoveCheck = { advert: DestinationAdvert; fingerprint: string; updatedAt: string };
type Export = { manifest: Manifest; bundle: string };
type Stage = Export & {
  moveId: string;
  adapterId: string;
  title: string;
  rows: PrivateForkRow[];
  /** The branch the source had checked out. */
  branch?: string;
  /** What the agent does first on the destination. Only for the owner's own workers. */
  nextStep?: string;
};
export type CheckoutReview = { git: MoveReview['git']; path: string };
type Receipt = Pick<MoveLink, 'moveId' | 'fingerprint'>;

export function createSessionMovesApi(
  http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>,
  port: number,
) {
  const root = http.apiBase(port) + '/api';
  const origin = (chatId: string) => `${root}/chats/${encodeURIComponent(chatId)}/move`;
  const request = (chatId: string, id: string) => `${origin(chatId)}/requests/${encodeURIComponent(id)}`;
  const target = (projectId: string) => `${root}/projects/${encodeURIComponent(projectId)}/continuations`;
  return {
    /** This worker's stable, nonsecret id; a personal move link stores it as `worker:<id>`. */
    identity: () => http.request<{ id: string }>('GET', `${root}/projects/continuation-worker-id`),
    status: (chatId: string) => http.request<MoveLink | null>('GET', origin(chatId)),
    resolve: (chatId: string, receipt: Receipt) =>
      http.request<MoveLink | null>('POST', origin(chatId) + '/resolve', receipt),
    /** The moves the chat's agent suggested, oldest first. At most one is pending. */
    requests: (chatId: string) => http.request<MoveRequest[]>('GET', origin(chatId) + '/requests'),
    declineRequest: (chatId: string, id: string) => http.request<MoveRequest>('POST', request(chatId, id) + '/decline'),
    /** Records the move that carries the suggestion out. It moves nothing, and repeats safely for the same `moveId`. */
    acceptRequest: (chatId: string, id: string, moveId: string) =>
      http.request<MoveRequest>('POST', request(chatId, id) + '/accept', { moveId }),
    advertise: (projectId: string) => http.request<DestinationAdvert>('GET', target(projectId)),
    review: (chatId: string, advert: DestinationAdvert) =>
      http.request<MoveReview>('POST', origin(chatId) + '/review', advert),
    export: (chatId: string, check: MoveCheck) => http.request<Export>('POST', origin(chatId) + '/export', check),
    stage: (projectId: string, body: Stage) => http.request<Receipt>('POST', target(projectId) + '/stage', body),
    commit: (chatId: string, link: MoveLink, check: MoveCheck) =>
      http.request<MoveLink>('POST', origin(chatId) + '/commit', { link, check }),
    reviewCheckout: (projectId: string, receipt: Receipt) =>
      http.request<CheckoutReview>('POST', target(projectId) + '/review', receipt),
    activate: (projectId: string, receipt: Receipt & { reviewedFingerprint?: string }) =>
      http.request<Chat>('POST', target(projectId) + '/activate', receipt),
    discard: (projectId: string, receipt: Receipt) =>
      http.request<boolean>('POST', target(projectId) + '/discard', receipt),
  };
}
export type SessionMovesApi = ReturnType<typeof createSessionMovesApi>;
