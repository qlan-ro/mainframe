import { beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useBootAutoSelect } from '../use-boot-auto-select';
import { useLastSessionStore } from '../../../../store/last-session';
import { resetSessionListLoadState, useSessionListLoadState } from '../../runtime/list-load-state';
import type { SessionItem } from '../../view-model/chat-to-thread-custom';

const { settle, decide } = vi.hoisted(() => ({ settle: vi.fn(), decide: vi.fn() }));
vi.mock('../../runtime/boot-chat-prewarm', () => ({ settleBootPrewarm: settle }));
vi.mock('../../runtime/boot-restore', () => ({ decideBootRestore: decide }));
vi.mock('../../runtime/new-thread-coordinator', () => ({
  isCreateInFlight: (id: string) => id === '__LOCALID_sending',
}));

const item = (id: string, updatedAt: number, status = 'regular', threadId = id, projectId = 'p1') =>
  ({ id: threadId, remoteId: id, status, custom: { projectId, updatedAt } }) as unknown as SessionItem;
const REMEMBERED = item('old', 1);
const LATEST = item('new', 9);

const switchToThread = vi.fn();
const threads = { switchToThread } as never;

function boot(items: SessionItem[], main: string | null = '__LOCALID_boot', pending = false) {
  const view = renderHook((props) => useBootAutoSelect(props.items, main, threads, props.pending, props.loading), {
    initialProps: { items, pending, loading: false },
  });
  return (next: SessionItem[], loading = false) => view.rerender({ items: next, pending: false, loading });
}

beforeEach(() => {
  vi.clearAllMocks();
  resetSessionListLoadState();
  useLastSessionStore.setState({ lastSessionId: 'old' });
});

/** `boots`: boot switches to the chat. `stays`: it leaves the user where they are. */
it.each<[name: string, args: Parameters<typeof boot>, does: 'boots' | 'stays', chat: string | null]>([
  ['the remembered chat is listed', [[REMEMBERED, LATEST]], 'boots', 'old'],
  ['nothing is open yet', [[REMEMBERED, LATEST], null], 'boots', 'old'],
  ['the remembered chat is in another project', [[item('old', 1, 'regular', 'old', 'p2'), LATEST]], 'boots', 'old'],
  ['the remembered chat was deleted', [[item('a', 1), LATEST]], 'boots', 'new'],
  ['the remembered chat was archived', [[item('old', 99, 'archived'), item('a', 1), LATEST]], 'boots', 'new'],
  ['every chat is archived', [[item('old', 9, 'archived')]], 'stays', null],
  ['the user is on a chat', [[REMEMBERED, LATEST], 'new'], 'stays', 'new'],
  [
    'the user is on a chat made this run',
    [[REMEMBERED, item('new', 9, 'regular', '__LOCALID_x')], '__LOCALID_x'],
    'stays',
    'new',
  ],
  ['a create is in flight', [[REMEMBERED], '__LOCALID_sending'], 'stays', null],
  ['a New switch is pending', [[REMEMBERED], '__LOCALID_boot', true], 'stays', null],
])('when %s, decides once for good', (_name, args, does, chat) => {
  const list = boot(...args);
  list([...args[0], item('later', 100)]);
  expect(switchToThread.mock.calls).toEqual(does === 'boots' ? [[chat]] : []);
  const listed = args[0].filter(({ status }) => status !== 'archived').map(({ remoteId }) => remoteId);
  expect(settle).toHaveBeenCalledExactlyOnceWith(chat, new Set(listed));
  expect(decide).toHaveBeenCalledExactlyOnceWith(chat);
});

it.each<[name: string, finish: () => void, items: SessionItem[], chat: string | null]>([
  ['an empty list loaded', () => useSessionListLoadState.getState().markLoaded(), [], null],
  ['the list failed', () => useSessionListLoadState.getState().setFailed(true), [], null],
  // The adapter latches `loaded` before the runtime's items and `isLoading` catch up.
  ['the loaded list is published', () => useSessionListLoadState.getState().markLoaded(), [REMEMBERED], 'old'],
])('decides nothing until %s', (_name, finish, items, chat) => {
  const list = boot([]);
  list([], true);
  act(finish);
  expect(settle).not.toHaveBeenCalled();
  expect(decide).not.toHaveBeenCalled();
  list(items);
  expect(settle).toHaveBeenCalledExactlyOnceWith(chat, new Set(items.map(({ id }) => id)));
  expect(decide).toHaveBeenCalledExactlyOnceWith(chat);
});
