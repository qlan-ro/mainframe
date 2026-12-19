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

export function poller(link: BotLink, mine: string, first: string | undefined, apply: (s: SessionState) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let running = false;
  let again = false;
  const state: Poller = { link, id: first, poll: () => void tick() };
  async function read() {
    state.id ??= (await link.sessions()).find((s) => s.kind === 'direct' && s.membershipId === mine)?.id;
    return !stopped && state.id ? link.session(state.id) : undefined;
  }
  async function tick() {
    if (stopped) return;
    if (running) return void (again = true);
    running = true;
    clearTimeout(timer);
    let delay = SLOW;
    try {
      const session = await read();
      if (stopped) return;
      apply({ status: 'ready', session });
      delay = session?.running ? FAST : SLOW;
    } catch (error) {
      if (stopped) return;
      if (accessLost(error)) {
        const missing = error instanceof CloudError && error.status === 404;
        apply({ status: 'lost', message: missing ? 'This shared conversation is unavailable.' : LOST });
        return;
      }
      apply({ status: 'offline' });
    }
    running = false;
    if (again) {
      again = false;
      return tick();
    }
    if (!stopped) timer = setTimeout(() => void tick(), delay);
  }
  return {
    state,
    stop() {
      stopped = true;
      clearTimeout(timer);
      link.close();
    },
  };
}
