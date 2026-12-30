/** A shared project, two people in it and the answers of one worker. */
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { RelayRefusal } from '@qlan-ro/mainframe-client-core/api/cloud-relay-device';
import type { UnseenContent } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import type { Grant } from '@qlan-ro/mainframe-client-core/api/cloud-relay';
import type { MoveConversation, MoveReview } from '@qlan-ro/mainframe-client-core/api/session-moves';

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
export const unseenOf = (over: Partial<UnseenContent> = {}): UnseenContent => ({
  secrets: list([]),
  excluded: list([]),
  losses: [],
  ...over,
});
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
  'GET /api/chats/c1/move/source': { sourceId: SOURCE_ID, offerId: null, prepared: false },
  'GET /api/projects/handoffs': { publicKey: 'worker-key', outgoing: [], incoming: [] },
  'POST /api/chats/c1/move/offer-review': {
    ...review,
    advert: { objectFormat: 'sha1', tips: ['remote-tip'] },
    unseen: unseenOf(),
  },
  'POST /api/chats/c1/move/review': review,
  'POST /api/chats/c1/move/export-stream': () => new Response(BUNDLE),
  'POST /api/chats/c1/move/arrived': { ok: true },
  'POST /api/chats/c1/move/resolve': null,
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
    const data: unknown = await (typeof route === 'function' ? (route as (b: unknown) => unknown)(body) : route);
    if (data instanceof Error) throw data;
    if (data instanceof Response) return data;
    if (data instanceof Refusal)
      return Response.json({ success: false, error: data.error, code: data.code }, { status: data.status });
    return Response.json({ success: true, data });
  }
  return { fetch, calls, log };
}

export const reviewRoutes = (r: MoveReview): Routes => ({
  'POST /api/chats/c1/move/review': r,
  'POST /api/chats/c1/move/offer-review': { ...r, advert: { objectFormat: 'sha1', tips: [] } },
});

export const offerRoutes: Routes = {
  'POST /api/chats/c1/move/offer': { sourceId: SOURCE_ID, offerId: null },
  'POST /api/chats/c1/move/offer/sent': (body: { offerId: string }) => ({ sourceId: SOURCE_ID, ...body }),
  'POST /api/chats/c1/move/offer/release': true,
};
