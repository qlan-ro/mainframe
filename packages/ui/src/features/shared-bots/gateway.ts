import { CloudError, cloudRequester, type CloudRequest } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudBotsApi } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { parseSession, parseSessions, parseSent } from './snapshots';
import type { BotDecision, BotMessage } from './types';

type Ticket = { ticket: string; until: number };
type Fetcher = typeof fetch;

const EARLY = 30_000;
const LONGEST = 4 * 60_000;
const TICKET = /^[A-Za-z0-9_-]{1,256}$/;
const REQUEST_ID = /^[A-Za-z0-9_-]{1,128}$/;

export function accessLost(error: unknown) {
  return error instanceof CloudError && [401, 403, 404].includes(error.status);
}

function tickets(api: Pick<CloudBotsApi, 'access' | 'release'>, botId: string, closed: () => boolean) {
  let held: Ticket | undefined;
  let pending: Promise<string> | undefined;
  const drop = () => {
    if (held) void api.release(botId, held.ticket).catch(() => undefined);
    held = undefined;
  };
  async function issue() {
    drop();
    const access = await api.access(botId);
    if (access.botId !== botId || !TICKET.test(access.ticket)) throw new Error('Invalid shared bot access.');
    if (closed()) {
      void api.release(botId, access.ticket).catch(() => undefined);
      throw new DOMException('Closed', 'AbortError');
    }
    const expires = Date.parse(access.expiresAt) - EARLY;
    held = { ticket: access.ticket, until: Math.min(Date.now() + LONGEST, Math.max(Date.now(), expires)) };
    return access.ticket;
  }
  function current(fresh: boolean) {
    if (!fresh && held && Date.now() < held.until) return Promise.resolve(held.ticket);
    pending ??= issue().finally(() => (pending = undefined));
    return pending;
  }
  return { current, drop };
}

function sender(origin: string, fetcher: Fetcher, signal: AbortSignal) {
  return async function send(ticket: string, { path, method, body }: CloudRequest) {
    signal.throwIfAborted();
    const response = await fetcher(origin + path, {
      method,
      signal,
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      headers: {
        Authorization: `Bearer ${ticket}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const result: unknown = await response.json().catch(() => null);
    signal.throwIfAborted();
    return { status: response.status, body: result };
  };
}

export function connectBot(
  api: Pick<CloudBotsApi, 'access' | 'release'>,
  botId: string,
  origin: string,
  fetcher: Fetcher = fetch,
) {
  const abort = new AbortController();
  const held = tickets(api, botId, () => abort.signal.aborted);
  const send = sender(origin, fetcher, abort.signal);
  async function attempt(request: CloudRequest) {
    const reply = await send(await held.current(false), request);
    if (reply.status !== 401 && reply.status !== 403) return reply;
    return send(await held.current(true), request);
  }
  const request = cloudRequester(async (req) => {
    try {
      return await attempt(req);
    } catch (error) {
      if (abort.signal.aborted || error instanceof CloudError) throw error;
      return attempt(req);
    }
  });
  const at = (id: string) => `/shared-bot/sessions/${encodeURIComponent(id)}`;
  return {
    sessions: async () => parseSessions(await request('/shared-bot/sessions')),
    session: async (id: string) => parseSession(await request(at(id))),
    review: async (id: string, permissionId: string) => {
      const input = await request<unknown>(at(id) + '/permission/' + encodeURIComponent(permissionId));
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid tool request.');
      return JSON.stringify(input, null, 2);
    },
    stop: async (id: string) => void (await request(`${at(id)}/stop`, 'POST')),
    decide: async (id: string, permissionId: string, decision: BotDecision) =>
      void (await request(`${at(id)}/permission`, 'POST', { permissionId, decision })),
    send: async (message: BotMessage) => {
      if (!REQUEST_ID.test(message.requestId)) throw new Error('Invalid request ID.');
      if (!message.question.trim()) throw new Error('Write a message first.');
      return parseSent(await request('/shared-bot/messages', 'POST', message));
    },
    close() {
      abort.abort();
      held.drop();
    },
  };
}

export type BotLink = ReturnType<typeof connectBot>;
