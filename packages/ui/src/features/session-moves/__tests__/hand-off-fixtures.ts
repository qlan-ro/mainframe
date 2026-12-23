/** One signed-in owner with a shared project, two people in it and one other worker. Only the network is fake. */
import type { CloudMember, CloudRequest } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudApi } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { RelayRefusal } from '@qlan-ro/mainframe-client-core/api/cloud-relay-device';
import type { MoveReview } from '@qlan-ro/mainframe-client-core/api/session-moves';
import type { Account } from '../../cloud/account';
import type { MoveSource } from '../rows';

export const WORKER_ID = 'b'.repeat(32);
export const FINGERPRINT = 'f'.repeat(64);
export const SOURCE_ID = 'chat_ref_checkout';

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

export const source: MoveSource = {
  chatId: 'c1',
  localId: 'p1',
  adapterId: 'claude',
  title: 'Fix the checkout total',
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
      payloadBytes: 18_400,
      ...over,
    },
  };
}
export const withEnv = reviewOf({ unstaged: list([{ kind: 'added' as const, path: 'api/.env.local' }]) });
export const tooLarge = reviewOf({ payloadBytes: 73 * 1024 * 1024 });
export const partial = reviewOf({ unstaged: list([{ kind: 'modified' as const, path: 'src/a.ts' }], 340) });

export const offerOf = (over: Partial<CloudHandoffOffer> = {}): CloudHandoffOffer => ({
  id: 'o1',
  projectId: cloudProject.id,
  ownerId: 'm-ana',
  recipientId: 'm-olivia',
  sourceId: SOURCE_ID,
  title: source.title,
  status: 'pending',
  createdAt: '2026-12-23T09:00:00.000Z',
  expiresAt: '2026-12-30T09:00:00.000Z',
  decidedAt: null,
  ...over,
});

/** A Cloud that keeps its offers, so a decision shows in the next list. */
export function fakeCloud(offers: CloudHandoffOffer[] = [], membershipId = 'm-ana', online = true) {
  const calls: CloudRequest[] = [];
  const state = { offers, online };
  const project = { ...cloudProject, membershipId };
  const decided = { accept: 'accepted', decline: 'declined', withdraw: 'withdrawn', complete: 'completed' } as const;
  function answer({ path, method, body }: CloudRequest): unknown {
    if (path.endsWith('/members')) return members;
    if (path.endsWith('/source')) return { online: state.online };
    if (path.endsWith('/workspace')) return { projects: [project], invitations: [], issues: [] };
    if (path.endsWith('/handoffs') && method === 'GET') return state.offers;
    if (path.endsWith('/handoffs')) {
      const offer = offerOf({ ...(body as object), id: `o${state.offers.length + 1}` });
      state.offers = [offer, ...state.offers];
      return offer;
    }
    const [, id, action] = /handoffs\/([^/]+)\/(accept|decline|withdraw|complete)$/.exec(path) ?? [];
    if (!id) return [];
    state.offers = state.offers.map((offer) =>
      offer.id === id ? { ...offer, status: decided[action as keyof typeof decided], decidedAt: 'now' } : offer,
    );
    return state.offers.find((offer) => offer.id === id);
  }
  const transport: Account['transport'] = async (request) => {
    calls.push(request);
    const settled = state.offers.find((o) => request.path.endsWith(`/${o.id}/complete`) && o.status === 'withdrawn');
    if (settled) return { status: 409, body: { error: { code: 'handoff_decided', message: 'It was withdrawn.' } } };
    return { status: 200, body: { data: answer(request) } };
  };
  const me = members.find((m) => m.membershipId === membershipId)!;
  const account: Account = {
    profile: { id: me.id, name: me.name },
    api: createCloudApi(transport),
    signal: new AbortController().signal,
    transport,
  };
  return { account, calls, state, project };
}

/** Both workers' answers by path; a function sees the request body. */
export type Routes = Record<string, unknown>;
export const workerRoutes = (review: MoveReview = reviewOf()): Routes => ({
  'GET /api/projects/continuation-worker-id': { id: WORKER_ID },
  'GET /api/projects': [{ id: 'dest-north', name: 'North', path: '~/projects/north' }],
  'GET /api/adapters': [
    { id: 'claude', name: 'Claude', installed: true },
    { id: 'codex', name: 'Codex', installed: true },
  ],
  'GET /api/chats/c1/move': null,
  'POST /api/chats/c1/move/source': { sourceId: SOURCE_ID },
  'POST /api/chats/c1/move/offer-review': review,
  'POST /api/chats/c1/move/review': review,
  'POST /api/chats/c1/move/export': { manifest: review.git.manifest, bundle: 'YnVuZGxl' },
  'POST /api/chats/c1/move/commit': (body: { link: unknown }) => body.link,
  'GET /api/projects/dest-north/continuations': { objectFormat: 'sha1', tips: [] },
  'POST /api/projects/dest-north/continuations/stage': (body: { moveId: string }) => ({
    moveId: body.moveId,
    fingerprint: FINGERPRINT,
  }),
  'POST /api/projects/dest-north/continuations/activate': { id: 'dest-chat' },
  'POST /api/projects/dest-north/continuations/review': { ...review, path: '~/projects/north/.worktrees/checkout' },
  'GET /api/projects/p1/continuation-remote': { url: 'https://example.com/north.git' },
  'POST /api/projects/continuation-clone': { id: 'dest-north', name: 'North', path: '~/projects/north' },
  'POST /api/projects/continuations/take-over': {
    projectId: 'dest-north',
    moveId: 'move-1',
    fingerprint: FINGERPRINT,
  },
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

export function workerFetch(routes: Routes) {
  const calls: { key: string; body: unknown }[] = [];
  async function fetch(url: string, init: { method?: string; body?: unknown } = {}): Promise<Response> {
    const key = `${init.method ?? 'GET'} ${new URL(url).pathname}`;
    const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ key, body });
    if (!(key in routes)) return Response.json({ success: false, error: `No route ${key}` }, { status: 404 });
    const route = routes[key];
    const data: unknown = typeof route === 'function' ? (route as (b: unknown) => unknown)(body) : route;
    if (data instanceof Response) return data;
    if (data instanceof Refusal)
      return Response.json({ success: false, error: data.error, code: data.code }, { status: data.status });
    return Response.json({ success: true, data });
  }
  return { fetch, calls };
}
