import { CloudError, cloudRequester, type CloudRequest } from './cloud';
import { isUnchanged, parseSent, parseSession, parseSessions } from './shared-bot-snapshots';
import { closedError, heldTickets, type SharedBotTickets } from './shared-bot-tickets';
import type { BotDecision, BotMessage, BotSession } from './shared-bot-types';

export type SharedBotCall = { method: CloudRequest['method']; ticket: string; body?: unknown };

/** Platform port: performs one bot request and owns its fetch policy, scheme checks and timeout. */
export type SharedBotSend = (
  url: string,
  call: SharedBotCall,
  signal: AbortSignal,
) => Promise<{ status: number; body: unknown }>;

const REQUEST_ID = /^[A-Za-z0-9_-]{1,128}$/;

export function accessLost(error: unknown) {
  return error instanceof CloudError && [401, 403, 404].includes(error.status);
}

/** Authorizes each request with the held ticket, and tries once more with a new one or after a dropped connection. */
function authorized(api: SharedBotTickets, botId: string, origin: string, sendRequest: SharedBotSend) {
  const abort = new AbortController();
  const held = heldTickets(api, botId, () => abort.signal.aborted);
  const live = () => {
    if (abort.signal.aborted) throw closedError();
  };
  async function send(ticket: string, { path, method, body }: CloudRequest) {
    live();
    const reply = await sendRequest(origin + path, { method, ticket, body }, abort.signal);
    live();
    return reply;
  }
  async function attempt(request: CloudRequest) {
    live();
    const ticket = await held.current();
    const reply = await send(ticket, request);
    if (reply.status !== 401 && reply.status !== 403) return reply;
    live();
    return send(await held.current(ticket), request);
  }
  const request = cloudRequester(async (req) => {
    try {
      return await attempt(req);
    } catch (error) {
      if (abort.signal.aborted || error instanceof CloudError) throw error;
      return attempt(req);
    }
  });
  function close() {
    abort.abort();
    held.drop();
  }
  return { request, close };
}

export function connectSharedBot(api: SharedBotTickets, botId: string, origin: string, sendRequest: SharedBotSend) {
  const { request, close } = authorized(api, botId, origin, sendRequest);
  const at = (id: string) => `/shared-bot/sessions/${encodeURIComponent(id)}`;
  return {
    sessions: async () => parseSessions(await request('/shared-bot/sessions')),
    /** Resolves to `known` itself while the conversation still is what it was then. */
    session: async (id: string, known?: BotSession) => {
      const since = known?.revision ? `?revision=${encodeURIComponent(known.revision)}` : '';
      const answer = await request(at(id) + since);
      return known && isUnchanged(answer) ? known : parseSession(answer);
    },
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
    close,
  };
}

export type BotLink = ReturnType<typeof connectSharedBot>;
