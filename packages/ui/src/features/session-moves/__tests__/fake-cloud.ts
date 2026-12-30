/** One signed-in person's Cloud. Only the network is fake. */
import { createCloudApi, type CloudRequest } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudHandoffOffer, HandoffReadiness } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { Grant } from '@qlan-ro/mainframe-client-core/api/cloud-relay';
import type { Account } from '../../cloud/account';
import { isOpenOffer } from '../offers';
import { cloudProject, grantOf, members, offerOf } from './hand-off-fixtures';

const revoked = (e: { code: string; error: string }) => ({ status: 409, body: e });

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
    /** What the source worker last said. */
    source: 'waiting' as HandoffReadiness,
    /** The recipient accepts right after the offers were read. */
    acceptsAt: undefined as string | undefined,
    /** The source worker polls, but hasn't since the offer was accepted. */
    unbound: false,
    waiting: [] as Grant[],
    refuseCreate: false,
    loseComplete: false,
    loseSupersede: false,
  };
  const project = { ...cloudProject, membershipId };
  const decided = {
    accept: 'accepted',
    decline: 'declined',
    withdraw: 'withdrawn',
    supersede: 'withdrawn',
    complete: 'completed',
  } as const;

  function poll(id: string, body: unknown) {
    const decidedAt = state.acceptsAt;
    if (decidedAt) state.offers = state.offers.map((o) => (o.id === id ? { ...o, status: 'accepted', decidedAt } : o));
    state.source = (body as { state: HandoffReadiness }).state;
    const accepted = state.offers.find((o) => o.id === id)?.status === 'accepted';
    return { accepted, grants: accepted && state.source === 'ready' ? state.waiting.splice(0) : [] };
  }

  function stream(path: string, method: string, body: unknown) {
    const offer = state.offers.find(({ id }) => path.includes(`/${id}/`))!;
    if (path.endsWith('/source') && method === 'GET')
      return { status: 200, body: { data: { online: state.online, state: state.source } } };
    if (path.endsWith('/source')) return { status: 200, body: { data: poll(offer.id, body) } };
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
    const [, id, action] = /handoffs\/([^/]+)\/(accept|decline|withdraw|supersede|complete)$/.exec(path) ?? [];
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
      return revoked({ code: 'handoff_open', error: 'This session is already offered.' });
    if (state.offers.some((o) => path.endsWith(`/${o.id}/supersede`) && o.status === 'accepted'))
      return revoked({ code: 'handoff_accepted', error: 'It was accepted.' });
    const settled = state.offers.find((o) => path.endsWith(`/${o.id}/complete`) && !isOpenOffer(o));
    if (settled?.status === 'completed')
      return revoked({ code: 'handoff_taken', error: 'You took this session over on another of your workers.' });
    if (settled) return revoked({ code: 'handoff_decided', error: 'It was withdrawn.' });
    const data = answer(request);
    const lost = path.endsWith('/complete') ? state.loseComplete : path.endsWith('/supersede') && state.loseSupersede;
    if (lost) throw new TypeError('Failed to fetch');
    return { status: 200, body: { data } };
  };
  const { account, signOut } = accountOf(membershipId, transport);
  return { account, calls, log, state, project, signOut };
}
