import { CloudError } from './cloud';
import { accessLost, type BotLink } from './shared-bot-link';
import type { BotSession } from './shared-bot-types';

export type SessionState =
  | { status: 'loading' }
  | { status: 'ready'; session?: BotSession }
  | { status: 'offline' }
  | { status: 'lost'; message: string };

const FAST = 1500;
const SLOW = 5000;
export const LOST = 'You no longer have access to this shared bot.';

export type Poller = { link: BotLink; id?: string; poll: () => void };

/** Platform port: whether anyone can see the conversation. Voice has none, so it always polls. */
export interface Visibility {
  hidden(): boolean;
  /** Calls `shown` each time the conversation is back in view. */
  onShow(shown: () => void): () => void;
}

/** A consult gets one answer. Until there is one, the run may not have started yet. */
const settled = (session: BotSession | undefined) =>
  session?.kind === 'consult' &&
  !session.running &&
  !session.waiting &&
  session.rows.some((row) => row.role === 'assistant');

function failure(error: unknown): SessionState {
  if (!accessLost(error)) return { status: 'offline' };
  const missing = error instanceof CloudError && error.status === 404;
  return { status: 'lost', message: missing ? 'This shared conversation is unavailable.' : LOST };
}

/** The conversation now: `last` itself while nothing changed. */
async function readSession(poll: Poller, mine: string, last: SessionState): Promise<SessionState> {
  poll.id ??= (await poll.link.sessions()).find((s) => s.kind === 'direct' && s.membershipId === mine)?.id;
  if (!poll.id) return { status: 'ready' };
  const known = last.status === 'ready' && last.session?.id === poll.id ? last.session : undefined;
  const session = await poll.link.session(poll.id, known);
  return known && session === known ? last : { status: 'ready', session };
}

export function poller(
  link: BotLink,
  mine: string,
  first: string | undefined,
  apply: (s: SessionState) => void,
  visibility?: Visibility,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let running = false;
  let again = false;
  let last: SessionState = { status: 'loading' };
  const state: Poller = { link, id: first, poll: () => void tick() };
  const stopWatching = visibility?.onShow(() => void tick());

  function plan() {
    if (stopped || last.status === 'lost' || visibility?.hidden()) return;
    const session = last.status === 'ready' ? last.session : undefined;
    if (!settled(session)) timer = setTimeout(() => void tick(), session?.running ? FAST : SLOW);
  }

  async function tick() {
    clearTimeout(timer);
    if (stopped || last.status === 'lost') return;
    if (running) return void (again = true);
    running = true;
    const next = await readSession(state, mine, last).catch(failure);
    if (stopped) return;
    if (next !== last) apply((last = next));
    running = false;
    if (again) {
      again = false;
      return tick();
    }
    plan();
  }

  return {
    state,
    stop() {
      stopped = true;
      clearTimeout(timer);
      stopWatching?.();
      link.close();
    },
  };
}
