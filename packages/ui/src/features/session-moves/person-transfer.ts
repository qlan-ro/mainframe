/**
 * ASSUMED CONTRACT (worker package C1): the worker half of a hand-off to a
 * person. Cloud carries only the offer; both workers exchange the bundle over
 * the relay. No route here exists yet.
 *
 * Source worker
 *   POST /api/chats/{chat}/move/source        -> { sourceId }   stable per chat, opaque to Cloud
 *   POST /api/chats/{chat}/move/offer-review  -> MoveReview     compared with the Git remote
 *   Once the recipient completes the offer in Cloud, the source commits a MoveLink
 *   whose workerId is `member:<recipient membership id>`.
 * Destination worker
 *   POST /api/projects/continuations/take-over
 *     { offer, projectId | null, adapterId } -> { projectId, moveId, fingerprint }
 *     Runs after Cloud accepted the offer. `null` clones the project first.
 *     Repeating it for one offer returns the same receipt. It starts no turn.
 *     409 with a relay refusal { reason, code, peer } while a device isn't trusted.
 *   The existing continuations/review, activate and discard then apply.
 * Cloud
 *   GET /v1/projects/{project}/handoffs/{offer}/source -> { online }
 */
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import { cloudRequester } from '@qlan-ro/mainframe-client-core/api/cloud';
import { relayRefusal } from '@qlan-ro/mainframe-client-core/api/cloud-relay-device';
import { createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import type { ClientFetch } from '@qlan-ro/mainframe-client-core/api/http-port';
import type { MoveLink, MoveReview } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { apiBase, request } from '@/lib/api/http';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import type { Account } from '../cloud/account';
import { RelayRefused } from '../cloud/relay-device';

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

/** Turns a device refusal into the error that carries it, which the shared client would drop. */
const readingRefusals =
  (send: (...request: Parameters<ClientFetch>) => Promise<Response>): ClientFetch =>
  async (...request) => {
    const response = await send(...request);
    if (response.status !== 409) return response;
    const body: unknown = await response
      .clone()
      .json()
      .catch(() => null);
    const refusal = relayRefusal(body);
    if (refusal) throw new RelayRefused(refusal);
    return response;
  };

export function createTakeOverApi(
  target: Parameters<typeof createHttpClient>[0],
  send: (...request: Parameters<ClientFetch>) => Promise<Response>,
) {
  const http = createHttpClient(target, readingRefusals(send));
  const url = `${http.apiBase()}/api/projects/continuations/take-over`;
  return (input: TakeOverInput) => http.request<TakeOverReceipt>('POST', url, input);
}
