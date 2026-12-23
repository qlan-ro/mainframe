/**
 * ASSUMED CONTRACT (worker package C1): the worker half of a hand-off to a
 * person. Cloud carries only the offer; both workers exchange the bundle over
 * the relay. No route here exists yet.
 *
 * Source worker
 *   POST /api/chats/{chat}/move/source        -> { sourceId }   stable per chat, opaque to Cloud
 *   POST /api/chats/{chat}/move/offer-review  -> MoveReview     compared with the Git remote
 *   When the recipient's worker finishes, the source commits a MoveLink whose
 *   workerId is `member:<recipient membership id>`, and marks the offer completed.
 * Destination worker
 *   POST /api/projects/continuations/take-over
 *     { offer, projectId | null, adapterId } -> { projectId, moveId, fingerprint }
 *     Runs after Cloud accepted the offer. `null` clones the project first.
 *     Repeating it for one offer returns the same receipt. It starts no turn.
 *   The existing continuations/review, activate and discard then apply.
 * Cloud
 *   GET /v1/projects/{project}/handoffs/{offer}/source -> { online }
 */
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import { cloudRequester } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import type { MoveLink, MoveReview } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { apiBase, request } from '@/lib/api/http';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import type { Account } from '../cloud/account';

const MEMBER = 'member:';
/** The member a committed move went to, or undefined when it stayed with its owner. */
export const movedToMember = (link: MoveLink) =>
  link.workerId.startsWith(MEMBER) ? link.workerId.slice(MEMBER.length) : undefined;

const chatUrl = (chatId: string) => `${apiBase()}/api/chats/${encodeURIComponent(chatId)}/move`;
const sources = new Map<string, Promise<string>>();

/** The name Cloud knows the chat by. */
export function offerSource(chatId: string): Promise<string> {
  const key = JSON.stringify([getActiveDaemon().id, chatId]);
  const known = sources.get(key);
  if (known) return known;
  const read = request<{ sourceId: string }>('POST', `${chatUrl(chatId)}/source`).then(({ sourceId }) => sourceId);
  sources.set(key, read);
  read.catch(() => sources.delete(key));
  return read;
}

export const reviewForPerson = (chatId: string) => request<MoveReview>('POST', `${chatUrl(chatId)}/offer-review`);

/** Undefined when Cloud can't say. */
export async function sourceOnline(
  account: Account,
  offer: Pick<CloudHandoffOffer, 'id' | 'projectId'>,
): Promise<boolean | undefined> {
  const path = `/v1/projects/${encodeURIComponent(offer.projectId)}/handoffs/${encodeURIComponent(offer.id)}/source`;
  try {
    return (await cloudRequester(account.transport)<{ online: boolean }>(path)).online;
  } catch {
    return undefined;
  }
}

export interface TakeOverInput {
  offer: Pick<CloudHandoffOffer, 'id' | 'projectId' | 'decidedAt'>;
  projectId: string | null;
  adapterId: string;
}
export type TakeOverReceipt = Pick<MoveLink, 'projectId' | 'moveId' | 'fingerprint'>;

export function createTakeOverApi(http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>) {
  const url = `${http.apiBase()}/api/projects/continuations/take-over`;
  return (input: TakeOverInput) => http.request<TakeOverReceipt>('POST', url, input);
}
