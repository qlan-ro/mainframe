import { answerAuth, authState, CLOUD } from '../../lib/cloud/__tests__/fake-auth';

type Row = { role: 'user' | 'assistant' | 'tool'; text: string; complete: boolean; stopped?: boolean };
type Session = {
  id: string;
  membershipId: string;
  kind: 'direct' | 'consult';
  updatedAt: string;
  running: boolean;
  waiting: boolean;
  waitingReason?: 'permission' | 'question' | 'plan';
  permission?: { id: string; toolName: string };
  canStop?: boolean;
  rows: Row[];
};
type Call = { method: string; url: string; auth?: string; body?: Record<string, unknown> };
type State = ReturnType<typeof initial>;
type Body = Record<string, unknown>;

export const BOT_HOST = 'https://bot-61746c6173.bots.example';
const BASE = '/v1/projects/garden';
const reply = (status: number, body: unknown, url: string) => ({ status, url, text: async () => JSON.stringify(body) });
const ok = (data: unknown, url: string) => reply(200, { data }, url);
const denied = (url: string) => reply(403, { code: 'forbidden', error: 'No access.' }, url);
const missing = (url: string) => reply(404, { code: 'not_found', error: 'Not found.' }, url);

const PROJECT = { id: 'garden', name: 'Garden', membershipId: 'm-james', role: 'member' };
const BOT = {
  id: 'atlas',
  projectId: 'garden',
  workerId: 'w1',
  workerName: 'Studio Server',
  audienceRevision: 3,
  name: 'Atlas',
};
const STATIC: Record<string, unknown> = {
  [`${BASE}/members`]: [
    { membershipId: 'm-james', role: 'member', id: 'james', name: 'James' },
    { membershipId: 'm-olivia', role: 'owner', id: 'olivia', name: 'Olivia' },
  ],
  [`${BASE}/workers`]: [
    { id: 'w1', projectId: 'garden', name: 'Studio worker', grantedMembershipIds: ['m-james', 'm-olivia'] },
  ],
};

function initial() {
  return {
    auth: authState(),
    member: true,
    botAccess: true,
    /** The bot's worker doesn't answer. */
    botOffline: false,
    bot: {} as object,
    otherBots: [] as object[],
    removed: false,
    offers: [] as { id: string; status: string }[],
    dropReplies: 0,
    hold: null as Promise<void> | null,
    seen: new Set<unknown>(),
    tickets: 0,
    /** Each reader of a bot holds its own; one ends when it is released. */
    held: new Set<unknown>(),
    sessions: [] as Session[],
    calls: [] as Call[],
  };
}

function offers(state: State, path: string, url: string) {
  const [, id, action] = /\/handoffs\/([^/]+)\/(\w+)$/.exec(path) ?? [];
  if (action === 'decline') state.offers = state.offers.map((o) => (o.id === id ? { ...o, status: 'declined' } : o));
  return ok(id ? state.offers.find((o) => o.id === id) : state.offers, url);
}

function cloud(state: State, path: string, url: string, body?: Body) {
  if (path === '/v1/projects') return ok(state.member ? [PROJECT] : [], url);
  if (path.startsWith(BASE) && !state.member) return denied(url);
  if (path in STATIC) return ok(STATIC[path], url);
  if (path.startsWith(`${BASE}/handoffs`)) return offers(state, path, url);
  if (path === `${BASE}/shared-bots`) {
    const bot = { ...BOT, ...state.bot, removedAt: state.removed ? '2026-12-20T10:00:00Z' : null };
    return ok(state.botAccess && url.endsWith('?removed=true') === state.removed ? [bot, ...state.otherBots] : [], url);
  }
  if (path.endsWith('/access/release')) {
    state.held.delete(`Bearer ${String(body?.ticket)}`);
    return ok(null, url);
  }
  if (path !== `${BASE}/shared-bots/atlas/access`) return missing(url);
  if (!state.botAccess) return denied(url);
  state.tickets += 1;
  state.held.add(`Bearer ticket-${state.tickets}`);
  const expiresAt = new Date(Date.now() + 600_000).toISOString();
  return ok({ ticket: `ticket-${state.tickets}`, expiresAt, botId: 'atlas' }, url);
}

function send(state: State, body: Body, url: string) {
  let target = state.sessions.find((s) => s.kind === 'direct' && s.membershipId === 'm-james');
  if (!target) {
    const id = `direct-${body.requestId}`;
    const updatedAt = '2026-12-19T10:00:00Z';
    target = { id, membershipId: 'm-james', kind: 'direct', updatedAt, running: false, waiting: false, rows: [] };
    state.sessions.push(target);
  }
  if (!state.seen.has(body.requestId)) target.rows.push({ role: 'user', text: String(body.question), complete: true });
  state.seen.add(body.requestId);
  if (state.dropReplies-- > 0) throw new Error('Network request failed');
  return ok({ id: target.id }, url);
}

async function gateway(state: State, path: string, url: string, auth: string | undefined, body?: Body) {
  if (state.botOffline) throw new Error('Network request failed');
  if (!state.botAccess || !state.held.has(auth)) return denied(url);
  if (path === '/shared-bot/sessions')
    return ok(
      state.sessions.map(({ rows: _rows, ...rest }) => rest),
      url,
    );
  if (path === '/shared-bot/messages') return send(state, body!, url);
  const [, , , id, action, ask] = path.split('/');
  const session = state.sessions.find((s) => s.id === decodeURIComponent(id!));
  if (!session) return missing(url);
  if (!action) return ok({ ...session, revision: JSON.stringify(session) }, url);
  if (action === 'permission' && ask) {
    await state.hold;
    return ok({ command: 'rm -rf build' }, url);
  }
  if (action === 'permission') session.permission = undefined;
  if (action === 'stop') session.running = false;
  return ok(null, url);
}

export function fakeCloud() {
  const state = initial();
  const fetch = async (href: string, init: RequestInit) => {
    const { origin, pathname } = new URL(href);
    const auth = (init.headers as Record<string, string> | undefined)?.Authorization;
    const body = init.body ? (JSON.parse(String(init.body)) as Body) : undefined;
    state.calls.push({ method: init.method ?? 'GET', url: href, auth, body });
    if (origin === CLOUD) return answerAuth(state.auth, pathname, auth, body) ?? cloud(state, pathname, href, body);
    if (origin === BOT_HOST) return gateway(state, pathname, href, auth, body);
    throw new Error(`Unexpected request ${href}`);
  };
  return { state, fetch };
}
