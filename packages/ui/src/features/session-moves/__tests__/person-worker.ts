/** One worker's half of a hand-off to a person, kept as the real one keeps it. */
import type {
  HandoffArrival,
  HandoffPrepared,
  IncomingHandoff,
  OutgoingHandoff,
} from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import {
  cloudProject,
  conversation,
  FINGERPRINT,
  Refusal,
  reviewOf,
  SOURCE_ID,
  untrusted,
  type Routes,
} from './hand-off-fixtures';

const worktree = '~/projects/north/.worktrees/checkout';
export const arrivedChat: HandoffArrival = {
  state: 'arrived',
  title: conversation.title,
  adapterId: 'claude',
  branch: 'fix/checkout-total',
  remote: { name: 'origin', url: 'https://example.com/north.git' },
  leftOut: [],
  fingerprint: FINGERPRINT,
};
export const heldChat = (over: Partial<IncomingHandoff> = {}): IncomingHandoff => ({
  offerId: 'o1',
  projectId: cloudProject.id,
  localProjectId: 'p1',
  moveId: 'move-1',
  fingerprint: FINGERPRINT,
  title: conversation.title,
  adapterId: 'claude',
  completed: false,
  ...over,
});

/** The recipient's worker. `arrives` is what each accepted stream turns into, `refuses` what it says before. */
export function recipientWorker(over: Partial<ReturnType<typeof initial>> = {}) {
  const state = { ...initial(), ...over };
  const landed = () => {
    state.incoming = [heldChat()];
    state.unfinished = false;
    return { projectId: 'p1', moveId: 'move-1', fingerprint: FINGERPRINT };
  };
  const drop = () => {
    state.incoming = [];
    state.arrival = null;
    return true;
  };
  const routes: Routes = {
    'GET /api/projects': [{ id: 'p1', name: 'North', path: '~/projects/north' }],
    'GET /api/projects/handoffs': () => ({ publicKey: 'my-worker-key', outgoing: [], incoming: state.incoming }),
    'POST /api/projects/handoffs/receive': (body: { grant: { ticket: string } }) => {
      state.tickets.push(body.grant.ticket);
      if (state.refuses) return untrusted(state.refuses)();
      state.arrival = state.arrives;
      return state.arrival;
    },
    'GET /api/projects/handoffs/o1': () => state.arrival,
    'POST /api/projects/handoffs/o1/discard': drop,
    'POST /api/projects/p1/continuations/take-over': () => {
      const failed = state.cannotPrepare;
      if (!failed) return landed();
      if (failed === 'freed') state.incoming = [];
      return new Refusal(409, 'Couldn’t prepare this checkout.');
    },
    'POST /api/projects/p1/continuations/review': () =>
      state.unfinished ? new Refusal(409, 'The prepared worktree is unavailable.') : { ...reviewOf(), path: worktree },
    'POST /api/projects/p1/continuations/activate': () => {
      if (state.changed) return new Refusal(409, 'The files changed.');
      state.incoming = [];
      return { id: 'dest-chat' };
    },
    'POST /api/relay/trust': () => {
      state.refuses = undefined;
      return null;
    },
  };
  return { state, routes };
}
const initial = () => ({
  arrival: null as HandoffArrival | null,
  arrives: arrivedChat,
  incoming: [] as IncomingHandoff[],
  refuses: undefined as 'unverified' | 'waiting-for-owner' | undefined,
  changed: false,
  /** The copy was interrupted before its worktree was ready. */
  unfinished: false,
  /** `freed` once the worker removed the copy it couldn't finish. */
  cannotPrepare: undefined as 'freed' | 'stuck' | undefined,
  tickets: [] as string[],
});

/** The owner's worker at `origin`, with the files of `offer`. */
export function senderWorker(origin: string, offer: CloudHandoffOffer | null, over: Partial<OutgoingHandoff> = {}) {
  const kept: OutgoingHandoff = {
    chatId: 'c1',
    projectId: cloudProject.id,
    recipientId: 'm-olivia',
    sourceId: SOURCE_ID,
    offerId: offer?.id ?? null,
    prepared: false,
    chatDeleted: false,
    ...over,
  };
  const state = {
    outgoing: offer ? [kept] : [],
    /** What it says when it has to make the chat ready. */
    prepared: { state: 'ready' } as HandoffPrepared,
    busy: false,
    offline: false,
    key: `key of ${origin}`,
  };
  const done = <T>(answer: T) => {
    state.outgoing = [];
    return answer;
  };
  const link = { moveId: 'o1', workerId: 'member:m-olivia', projectId: cloudProject.id, fingerprint: FINGERPRINT };
  const at = (method: string, path: string) => `${method} ${origin}${path}`;
  const routes: Routes = {
    [at('GET', '/api/projects/handoffs')]: () =>
      state.offline
        ? new TypeError('Failed to fetch')
        : { publicKey: state.key, outgoing: state.outgoing, incoming: [] },
    [at('POST', '/api/chats/c1/move/offer/sent')]: ({ offerId }: { offerId: string }) => {
      state.outgoing = [{ ...kept, offerId }];
      return { sourceId: SOURCE_ID, offerId };
    },
    [at('POST', '/api/chats/c1/move/offer/prepare')]: () => state.prepared,
    [at('POST', '/api/chats/c1/move/offer/serve')]: null,
    [at('POST', '/api/chats/c1/move/offer/release')]: () => done(true),
    [at('POST', '/api/chats/c1/move/offer/complete')]: () =>
      state.busy ? new Refusal(409, 'Wait until the agent is idle.') : done(link),
  };
  return { state, routes };
}
