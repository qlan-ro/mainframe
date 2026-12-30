import type { CloudBotsApi } from './cloud-bots';

export type SharedBotTickets = Pick<CloudBotsApi, 'access' | 'release'>;

const EARLY = 30_000;
const LONGEST = 4 * 60_000;
const TICKET = /^[A-Za-z0-9_-]{1,256}$/;

export function closedError() {
  const error = new Error('Closed');
  error.name = 'AbortError';
  return error;
}

export function heldTickets(api: SharedBotTickets, botId: string, closed: () => boolean) {
  let held: { ticket: string; until: number } | undefined;
  let pending: Promise<string> | undefined;
  const release = (ticket: string) => void api.release(botId, ticket).catch(() => undefined);
  const drop = () => {
    if (held) release(held.ticket);
    held = undefined;
  };
  async function issue() {
    const access = await api.access(botId);
    if (access.botId !== botId || !TICKET.test(access.ticket)) throw new Error('Invalid shared bot access.');
    if (closed()) {
      release(access.ticket);
      throw closedError();
    }
    // Only now: a refused request must not cost the ticket that still works.
    drop();
    const expires = Date.parse(access.expiresAt) - EARLY;
    held = { ticket: access.ticket, until: Math.min(Date.now() + LONGEST, Math.max(Date.now(), expires)) };
    return access.ticket;
  }
  /** `refused` names the ticket the worker turned down. Another caller may have replaced it already. */
  function current(refused?: string) {
    if (held && held.ticket !== refused && Date.now() < held.until) return Promise.resolve(held.ticket);
    pending ??= issue().finally(() => (pending = undefined));
    return pending;
  }
  return { current, drop };
}
