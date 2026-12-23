/** One signed-in owner with a shared project, two people in it and one other worker. Only the network is fake. */
import type { CloudMember, CloudRequest } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudApi } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { RelayRefusal } from '@qlan-ro/mainframe-client-core/api/cloud-relay-device';
import type { Grant } from '@qlan-ro/mainframe-client-core/api/cloud-relay';
import type { MoveConversation, MoveReview } from '@qlan-ro/mainframe-client-core/api/session-moves';
import type { Account } from '../../cloud/account';
import { isOpenOffer } from '../offers';

export const WORKER_ID = 'b'.repeat(32);
export const FINGERPRINT = 'f'.repeat(64);
export const SOURCE_ID = 'chat_ref_checkout';
export const BUNDLE = 'manifest and packed commits';

const member = (membershipId: string, name: string, role: CloudMember['role'] = 'member'): CloudMember => ({
  membershipId,
  role,
  name,
  id: `user-${membershipId}`,
});
export const members = [member('m-ana', 'Ana', 'owner'), member('m-olivia', 'Olivia'), member('m-noah', 'Noah')];

export const cloudProject = {
  id: 'cloud-north',
  name: 'North',
  membershipId: 'm-ana',
  role: 'owner' as const,
  coordinatorName: null,
  coordinatorRevision: 0,
};

export const conversation: MoveConversation = {
  adapterId: 'claude',
  title: 'Fix the checkout total',
  updatedAt: 't1',
  rows: [
    { role: 'user', text: 'The total ignores the discount.', complete: true },
    { role: 'assistant', text: 'The discount was applied after tax. I moved it and added a test.', complete: true },
  ],
};

type Git = MoveReview['git'];
const list = <T>(items: T[], total = items.length) => ({ total, items });

export function reviewOf(over: Partial<Git> = {}): MoveReview {
  return {
    updatedAt: 't1',
    shared: false,
    losses: [],
    scheduled: [],
    git: {
      manifest: { fingerprint: FINGERPRINT, head: 'a1b2c3d4e5' } as Git['manifest'],
      branch: 'fix/checkout-total',
      commits: list([{ sha: '9f3c2ab01d', subject: 'Apply the discount before tax' }]),
      staged: list([{ kind: 'modified' as const, path: 'src/cart/total.ts' }]),
      unstaged: list([
        { kind: 'modified' as const, path: 'src/cart/total.test.ts' },
        { kind: 'added' as const, path: 'src/cart/discount.ts' },
      ]),
      ignored: list(['.env', 'dist/']),
      secrets: list([]),
      payloadBytes: 18_400,
      ...over,
    },
  };
}
export const withEnv = reviewOf({
  unstaged: list([{ kind: 'added' as const, path: 'api/.env.local' }]),
  secrets: list(['api/.env.local']),
});
export const tooLarge = reviewOf({ payloadBytes: 73 * 1024 * 1024 });

export const offerOf = (over: Partial<CloudHandoffOffer> = {}): CloudHandoffOffer => ({
  id: 'o1',
  projectId: cloudProject.id,
  ownerId: 'm-ana',
  recipientId: 'm-olivia',
  sourceId: SOURCE_ID,
  title: conversation.title,
  status: 'pending',
  createdAt: '2026-12-23T09:00:00.000Z',
  expiresAt: '2026-12-30T09:00:00.000Z',
  decidedAt: null,
  completedKey: null,
  ...over,
});

const revoked = (e: { code: string; error: string }) => ({ status: 409, body: e });

/** A stream Cloud opens for `offer`. Each call gives another one. */
let tickets = 0;
export const grantOf = (offer: CloudHandoffOffer, viewerKey: string): Grant => ({
  ticket: `ticket-${++tickets}`,
  connectionId: `connection-${tickets}`,
  binding: {
    kind: 'handoff',
    projectId: offer.projectId,
    resourceId: offer.id,
    sourceId: offer.sourceId,
    revision: offer.decidedAt ?? '',
    owner: { userId: 'owner', membershipId: offer.ownerId, publicKey: 'owner-key' },
    viewer: { userId: 'viewer', membershipId: offer.recipientId, publicKey: viewerKey },
  },
});

function accountOf(membershipId: string, transport: Account['transport']) {
  const { id, name } = members.find((m) => m.membershipId === membershipId)!;
  const controller = new AbortController();
  const account: Account = {
    profile: { id, name },
    api: createCloudApi(transport),
    signal: controller.signal,
    transport,
  };
  return { account, signOut: () => controller.abort() };
}

/** A Cloud that keeps its offers, so a decision shows in the next list. */
export function fakeCloud(offers: CloudHandoffOffer[] = [], membershipId = 'm-ana', online = true) {
  const calls: CloudRequest[] = [];
  const log: string[] = [];
  const state = {
    /** What the list shows. */
    offers,
    /** Known to Cloud but not listed, as after this person left the project. */
    unlisted: [] as CloudHandoffOffer[],
    projectDeleted: false,
    /** This person was removed from the project. */
    left: false,
    workers: [] as { id: string; workspaceId: string }[],
    online,
    /** The source worker polls, but hasn't since the offer was accepted. */
    unbound: false,
    waiting: [] as Grant[],
    refuseCreate: false,
    loseComplete: false,
  };
  const project = { ...cloudProject, membershipId };
  const decided = { accept: 'accepted', decline: 'declined', withdraw: 'withdrawn', complete: 'completed' } as const;

  function stream(path: string, method: string, body: unknown) {
    const offer = state.offers.find(({ id }) => path.includes(`/${id}/`))!;
    if (path.endsWith('/source') && method === 'GET') return { status: 200, body: { data: { online: state.online } } };
    if (path.endsWith('/source')) return { status: 200, body: { data: state.waiting.splice(0) } };
    if (offer.status !== 'accepted') return revoked({ code: 'handoff_decided', error: 'It was withdrawn.' });
    if (!state.online || state.unbound)
      return revoked({ code: 'source_offline', error: 'The other worker is offline.' });
    return { status: 200, body: { data: grantOf(offer, (body as { publicKey: string }).publicKey) } };
  }

  function outcome(id: string) {
    const offer = [...state.offers, ...state.unlisted].find((one) => one.id === id);
    if (offer) return { status: 200, body: { data: offer } };
    if (state.projectDeleted) return { status: 410, body: { code: 'project_deleted', error: 'It was deleted.' } };
    return { status: 404, body: { code: 'handoff_not_found', error: 'Not found.' } };
  }

  function answer({ path, method, body }: CloudRequest): unknown {
    if (path.endsWith('/members')) return members;
    const entered = state.workers.find(({ id }) => path.endsWith(`/workers/${id}/access`));
    if (entered) {
      const expiresAt = new Date(Date.now() + 600_000).toISOString();
      return { ticket: 'pass', workspaceId: entered.workspaceId, expiresAt };
    }
    if (path.endsWith('/workspace'))
      return { projects: state.left ? [] : [project], invitations: [], projectRevisions: {}, issues: [] };
    if (path.endsWith('/handoffs') && method === 'GET') return state.offers;
    if (path.endsWith('/handoffs')) {
      const offer = offerOf({ ...(body as object), id: `o${state.offers.length + 1}` });
      state.offers = [offer, ...state.offers];
      return offer;
    }
    const [, id, action] = /handoffs\/([^/]+)\/(accept|decline|withdraw|complete)$/.exec(path) ?? [];
    if (!id) return [];
    const completedKey = action === 'complete' ? (body as { publicKey: string }).publicKey : null;
    const change = { status: decided[action as keyof typeof decided], decidedAt: 'now', completedKey };
    state.offers = state.offers.map((offer) => (offer.id === id ? { ...offer, ...change } : offer));
    return state.offers.find((offer) => offer.id === id);
  }
  const transport: Account['transport'] = async (request) => {
    const { path, method, body } = request;
    calls.push(request);
    if (/\/(source|relay)$/.test(path)) {
      log.push(`cloud ${method} ${path.split('/').pop()}`);
      return stream(path, method, body);
    }
    const [, asked] = /handoffs\/([^/]+)$/.exec(path) ?? [];
    if (asked) return outcome(asked);
    if (method !== 'GET') log.push(`cloud ${path.split('/').pop()}`);
    if (state.refuseCreate && method === 'POST' && path.endsWith('/handoffs'))
      return revoked({ code: 'handoff_open', error: 'This chat is already offered.' });
    const settled = state.offers.find((o) => path.endsWith(`/${o.id}/complete`) && !isOpenOffer(o));
    if (settled?.status === 'completed')
      return revoked({ code: 'handoff_taken', error: 'You took this chat over on another of your workers.' });
    if (settled) return revoked({ code: 'handoff_decided', error: 'It was withdrawn.' });
    const data = answer(request);
    if (state.loseComplete && path.endsWith('/complete')) throw new TypeError('Failed to fetch');
    return { status: 200, body: { data } };
  };
  const { account, signOut } = accountOf(membershipId, transport);
  return { account, calls, log, state, project, signOut };
}

/** Both workers' answers by path, or by origin and path where they differ. A function sees the request body. */
export type Routes = Record<string, unknown>;
export const workerRoutes = (review: MoveReview = reviewOf()): Routes => ({
  'GET /api/projects/continuation-worker-id': { id: WORKER_ID },
  'GET /api/projects': [{ id: 'dest-north', name: 'North', path: '~/projects/north' }],
  'GET /api/adapters': [
    { id: 'claude', name: 'Claude', installed: true },
    { id: 'codex', name: 'Codex', installed: true },
  ],
  'GET /api/chats/c1/move': null,
  'GET /api/chats/c1/move/conversation': conversation,
  'GET /api/chats/c1/move/remote': { remote: { name: 'origin', url: 'https://example.com/north.git' }, reason: null },
  'GET /api/chats/c1/move/source': { sourceId: SOURCE_ID, offerId: null },
  'GET /api/projects/handoffs': { publicKey: 'worker-key', outgoing: [], incoming: [] },
  'POST /api/chats/c1/move/offer-review': { ...review, advert: { objectFormat: 'sha1', tips: ['remote-tip'] } },
  'POST /api/chats/c1/move/review': review,
  'POST /api/chats/c1/move/export-stream': () => new Response(BUNDLE),
  'POST /api/chats/c1/move/arrived': { ok: true },
  'POST /api/chats/c1/move/commit': (body: { link: unknown }) => body.link,
  'GET /api/projects/dest-north/continuations': { objectFormat: 'sha1', tips: [] },
  'PUT /api/projects/dest-north/continuations/*/bundle': { moveId: 'move-1', fingerprint: FINGERPRINT, bytes: 27 },
  'POST /api/projects/dest-north/continuations/stage': (body: { moveId: string }) => ({
    moveId: body.moveId,
    fingerprint: FINGERPRINT,
  }),
  'POST /api/projects/dest-north/continuations/activate': { id: 'dest-chat' },
  'POST /api/projects/dest-north/continuations/review': { ...review, path: '~/projects/north/.worktrees/checkout' },
});

/** A worker's answer while one of the two people hasn't trusted the other's device. */
export const untrusted = (reason: RelayRefusal['reason']) => () =>
  Response.json({ reason, code: '12345'.repeat(12), peer: devicePeer }, { status: 409 });
export const devicePeer = { userId: 'user-m-olivia', membershipId: 'm-olivia', publicKey: 'olivia-key' };

export class Refusal {
  constructor(
    readonly status: number,
    readonly error: string,
    readonly code?: string,
  ) {}
}

/** Moves and clones carry an ID the dialog made up; a route names it `*`. */
const anyId = (path: string) =>
  path.replace(/(\/clones\/)[^/]+/, '$1*').replace(/(\/continuations\/)[^/]+(\/bundle)$/, '$1*$2');

function read(body: unknown): unknown {
  if (typeof body === 'string') return JSON.parse(body);
  return body === undefined ? undefined : new TextDecoder().decode(body as ArrayBuffer);
}

export function workerFetch(routes: Routes, log: string[] = []) {
  const calls: { key: string; origin: string; body: unknown }[] = [];
  async function fetch(url: string, init: { method?: string; body?: unknown } = {}): Promise<Response> {
    const { origin, pathname: path } = new URL(url);
    const method = init.method ?? 'GET';
    const key = `${method} ${path}`;
    const body = read(init.body);
    calls.push({ key, origin, body });
    if (method !== 'GET') log.push(`worker ${path.split('/').pop()}`);
    const found = [`${method} ${origin}${path}`, key, `${method} ${anyId(path)}`].find((name) => name in routes);
    if (!found) return Response.json({ success: false, error: `No route ${key}` }, { status: 404 });
    const route = routes[found];
    const data: unknown = typeof route === 'function' ? (route as (b: unknown) => unknown)(body) : route;
    if (data instanceof Error) throw data;
    if (data instanceof Response) return data;
    if (data instanceof Refusal)
      return Response.json({ success: false, error: data.error, code: data.code }, { status: data.status });
    return Response.json({ success: true, data });
  }
  return { fetch, calls, log };
}
