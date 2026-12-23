/** One worker's half of a hand-off to a person: the owner's side and the recipient's side. */
import { relayRefusal } from '@qlan-ro/mainframe-client-core/api/cloud-relay-device';
import { createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import type { ClientFetch } from '@qlan-ro/mainframe-client-core/api/http-port';
import {
  createHandoffArrivalsApi,
  createHandoffSourceApi,
  MEMBER_LINK,
} from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import type { MoveLink } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { apiBase, request } from '@/lib/api/http';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { RelayRefused } from '../cloud/relay-device';

/** The member a committed move went to, or undefined when it stayed with its owner. */
export const movedToMember = (link: MoveLink) =>
  link.workerId.startsWith(MEMBER_LINK) ? link.workerId.slice(MEMBER_LINK.length) : undefined;

export interface HandoffClient {
  source: ReturnType<typeof createHandoffSourceApi>;
  arrivals: ReturnType<typeof createHandoffArrivalsApi>;
}

const clientOf = (http: Parameters<typeof createHandoffSourceApi>[0]): HandoffClient => ({
  source: createHandoffSourceApi(http, 0),
  arrivals: createHandoffArrivalsApi(http, 0),
});

/** The worker in use. */
export const activeHandoffs = () => clientOf({ apiBase, request });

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

/** A worker reached through its own access, without switching to it. */
export const handoffClient = (
  access: Parameters<typeof createHttpClient>[0],
  send: (...request: Parameters<ClientFetch>) => Promise<Response>,
) => clientOf(createHttpClient(access, readingRefusals(send)));

const sources = new Map<string, Promise<string>>();

/** The name Cloud knows the chat by. It never changes. */
export function offerSource(chatId: string): Promise<string> {
  const key = JSON.stringify([getActiveDaemon().id, chatId]);
  const known = sources.get(key);
  if (known) return known;
  const read = activeHandoffs()
    .source.source(chatId)
    .then(({ sourceId }) => sourceId);
  sources.set(key, read);
  read.catch(() => sources.delete(key));
  return read;
}
