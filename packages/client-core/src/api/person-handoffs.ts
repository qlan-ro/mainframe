/** The worker half of handing a chat to another member. Cloud carries the offer, the workers carry the chat. */
import type { CloudHandoffOffer } from './cloud-handoffs';
import type { Grant } from './cloud-relay';
import type { createHttpClient } from './http';
import type { DestinationAdvert, MoveCheck, MoveLink, MoveRemote, MoveReview } from './session-moves';

/** Compared with what the Git remote has. Send `advert` back in `HandoffOfferInput.check`. */
export type PersonReview = MoveReview & { advert: DestinationAdvert };
/** `sourceId` names the chat to Cloud and never changes. `offerId` is the open offer this worker holds files for. */
export type HandoffSource = { sourceId: string; offerId: string | null };
/** `projectId`, `ownerId` and `recipientId` are Cloud's project and membership IDs. */
export type HandoffOfferInput = { check: MoveCheck; projectId: string; ownerId: string; recipientId: string };
/** Files this worker keeps for a chat its owner offered. `offerId` is null until `offerSent`. */
export type OutgoingHandoff = HandoffSource & {
  chatId: string;
  projectId: string;
  recipientId: string;
  /** The chat or its project was removed here. Withdraw the offer in Cloud, then `release` it. */
  chatDeleted: boolean;
};
/** A copy that isn't a chat yet. `completed` means it was already taken over and only has to be opened. */
export type IncomingHandoff = {
  offerId: string;
  /** Cloud's project ID. */
  projectId: string;
  localProjectId: string;
  moveId: string;
  fingerprint: string;
  title: string;
  adapterId: string;
  completed: boolean;
};
export type WorkerHandoffs = { publicKey: string; outgoing: OutgoingHandoff[]; incoming: IncomingHandoff[] };
/** `failed` can be received again with a new grant. */
export type HandoffArrival =
  | { state: 'receiving' }
  | { state: 'failed'; error: string }
  | {
      state: 'arrived';
      title: string;
      adapterId: string;
      branch: string | null;
      remote: MoveRemote['remote'];
      fingerprint: string;
    };
export type TakeOverReceipt = Pick<MoveLink, 'projectId' | 'moveId' | 'fingerprint'>;

/** The link of a chat another member took over names them in place of a worker. */
export const MEMBER_LINK = 'member:';

type Http = Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>;

/** Runs on the worker that has the chat. */
export function createHandoffSourceApi(http: Http, port: number) {
  const url = (chatId: string, path: string) =>
    `${http.apiBase(port)}/api/chats/${encodeURIComponent(chatId)}/move/${path}`;
  return {
    source: (chatId: string) => http.request<HandoffSource>('GET', url(chatId, 'source')),
    review: (chatId: string) => http.request<PersonReview>('POST', url(chatId, 'offer-review')),
    /** Keeps the reviewed files and conversation for the recipient. 409 while another offer is open or after a change. */
    offer: (chatId: string, input: HandoffOfferInput) =>
      http.request<HandoffSource>('POST', url(chatId, 'offer'), input),
    /** Ties the kept files to the offer Cloud created from them. */
    offerSent: (chatId: string, offerId: string) =>
      http.request<HandoffSource>('POST', url(chatId, 'offer/sent'), { offerId }),
    /**
     * Sends the files over one stream, after `offerSent`. Answers once the stream is open and sends in the background.
     * 409 with a `RelayRefusal` body while the recipient's device has to be confirmed here.
     */
    serve: (chatId: string, offer: Pick<CloudHandoffOffer, 'id' | 'decidedAt'>, grant: Grant) =>
      http.request<null>('POST', url(chatId, 'offer/serve'), {
        offerId: offer.id,
        decidedAt: offer.decidedAt,
        grant,
      }),
    /** After Cloud lists the offer as completed: the original becomes read-only. Repeats safely. */
    completed: (chatId: string, offerId: string) =>
      http.request<MoveLink>('POST', url(chatId, 'offer/complete'), { offerId }),
    /** Drops the kept files of an offer that ended, or with null of one Cloud never created. */
    release: (chatId: string, offerId: string | null) =>
      http.request<boolean>('POST', url(chatId, 'offer/release'), { offerId }),
  };
}

/** Runs on the recipient's worker, except `list`, which both use. */
export function createHandoffArrivalsApi(http: Http, port: number) {
  const root = `${http.apiBase(port)}/api/projects`;
  const one = (offerId: string) => `${root}/handoffs/${encodeURIComponent(offerId)}`;
  return {
    /** Every hand-off this worker still holds something for, and the key Cloud needs for its streams. */
    list: () => http.request<WorkerHandoffs>('GET', `${root}/handoffs`),
    /**
     * Answers once the stream is open and receives in the background: poll `arrival`. An offer that arrived isn't
     * received again. 409 with a `RelayRefusal` body until both devices trust each other.
     */
    receive: (
      {
        id,
        projectId,
        sourceId,
        ownerId,
        recipientId,
        decidedAt,
      }: Omit<CloudHandoffOffer, 'title' | 'status' | 'completedKey'>,
      grant: Grant,
    ) =>
      http.request<HandoffArrival>('POST', `${root}/handoffs/receive`, {
        offer: { id, projectId, sourceId, ownerId, recipientId, decidedAt },
        grant,
      }),
    arrival: (offerId: string) => http.request<HandoffArrival | null>('GET', one(offerId)),
    /**
     * Puts an arrived chat's files in a new worktree of `localProjectId`. It starts nothing, and repeating it for one
     * offer finishes an interrupted copy or returns the first receipt. A copy that can't be prepared is removed but
     * what arrived stays, so another project can be chosen. Then use `reviewCheckout`, complete the offer in Cloud, and `activate`.
     */
    takeOver: (localProjectId: string, offerId: string, adapterId: string) =>
      http.request<TakeOverReceipt>('POST', `${root}/${encodeURIComponent(localProjectId)}/continuations/take-over`, {
        offerId,
        adapterId,
      }),
    /** Stops receiving and removes the copy, for an offer the owner took back. 409 once it is a chat. */
    discard: (offerId: string) => http.request<boolean>('POST', `${one(offerId)}/discard`),
  };
}
