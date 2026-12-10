/** useChatTasks over a daemon whose answers the test gives by hand. */
import { act, render } from '@testing-library/react';
import type { BackgroundTask } from '@qlan-ro/mainframe-types';
import { afterEach, beforeEach, vi } from 'vitest';
import { ConnectionStatusProvider, type ConnectionStatus } from '@/app/ConnectionStatusContext';

/** Requests answered by hand, in the order they were made. */
export const requests: {
  chatId: string;
  daemonId: string;
  signal: AbortSignal;
  answer: (tasks: BackgroundTask[]) => void;
  refuse: () => void;
}[] = [];
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: (chatId: string, signal: AbortSignal) =>
    new Promise((resolve, reject) => {
      const daemonId = getActiveDaemon().id;
      signal.addEventListener('abort', () => reject(signal.reason));
      requests.push({ chatId, daemonId, signal, answer: resolve, refuse: () => reject(new Error('refused')) });
    }),
}));

import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useChatTasks } from '../use-chat-tasks';

export const row = (status: BackgroundTask['status'], overrides: Partial<BackgroundTask> = {}) =>
  ({ id: 'bg-1', toolUseId: 'call-1', status, startedAt: 1, ...overrides }) as BackgroundTask;

interface Props {
  events?: object;
  visible?: boolean;
  chatId?: string;
  connected?: boolean;
}
type Shown = ReturnType<typeof useChatTasks>;
export type Hook = ReturnType<typeof mount>;
function Probe({ events, visible = true, chatId = 'parent', tell }: Props & { tell: (shown: Shown) => void }) {
  tell(useChatTasks(chatId, events as never, visible));
  return null;
}
const EVENTS = {};
export function mount(initial: Props = {}) {
  /** What every render since `clear` showed. */
  const renders: Shown[] = [];
  let props: Props = { events: EVENTS, connected: true, ...initial };
  const tree = ({ connected, ...rest }: Props) => (
    <ConnectionStatusProvider
      value={{ state: connected ? 'connected' : 'reconnecting', daemonStatus: '' } as ConnectionStatus}
    >
      <Probe {...rest} tell={(next) => renders.push(next)} />
    </ConnectionStatusProvider>
  );
  const view = render(tree(props));
  const get = () => renders[renders.length - 1]!;
  const set = (next: Props) => view.rerender(tree((props = { ...props, ...next })));
  return {
    get,
    renders,
    live: () => get().live,
    statuses: () => get().tasks?.map(({ status }: BackgroundTask) => status) ?? null,
    set,
    /** A background event: a new object of the same work. */
    event: () => set({ events: { ...props.events } }),
    unmount: view.unmount,
  };
}
export const answer = (at: number, ...tasks: BackgroundTask[]) => act(async () => requests[at]!.answer(tasks));
export const refuse = (at: number) => act(async () => requests[at]!.refuse());
export const pass = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));
/** The requests made so far, and those still on their way. */
export const made = () => requests.length;
export const open = () => requests.filter(({ signal }) => !signal.aborted).length;
export const AGES = 600_000;

beforeEach(() => {
  vi.useFakeTimers();
  setActiveDaemon({ ...getActiveDaemon(), id: 'local' });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  requests.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
