/** The chat header's side-chat button: where it shows, what a click does, and the status it reads off the side chat's shared controller. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

let threadListItem: { id: string; remoteId?: string; status: string };
let custom: { sideChatId?: string | null };
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (sel: (s: unknown) => unknown) => sel({ threadListItem, threads: { threadItems: [] } }),
}));
vi.mock('@/features/sessions/view-model/chat-to-thread-custom', () => ({ activeSessionCustom: () => custom }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({
  useDaemonPort: () => 31415,
  useKnownDaemonPort: () => 31415,
}));

const openSideChat = vi.fn();
vi.mock('../use-open-side-chat', () => ({ useOpenSideChat: () => openSideChat }));

const listeners = new Set<() => void>();
let sideChatState: object;
const getOrCreate = vi.fn((_id: string, _port: number) => ({
  getState: () => sideChatState,
  subscribeState: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
}));
vi.mock('@/features/sessions/runtime/chat-controller-registry', () => ({
  chatControllerRegistry: { getOrCreate: (id: string, port: number) => getOrCreate(id, port) },
}));

const computer = vi.hoisted(() => ({ notice: null as { kind: string } | null }));
vi.mock('@/features/computer-use/use-computer', () => ({ useChatComputer: () => computer }));

import { useLayoutStore } from '@/store/layout';
import { SideChatToggle } from '../SideChatToggle';

const chatState = (runState: string, permissions = {}) => ({
  runState: { type: runState },
  interactions: { permissions },
});
const toggle = () => screen.getByTestId('side-chat-toggle-parent-1');
const front = () => useLayoutStore.getState().run?.panes[0]?.active;

beforeEach(() => {
  threadListItem = { id: 'parent-1', status: 'regular' };
  custom = { sideChatId: 'side-1' };
  sideChatState = chatState('idle');
  computer.notice = null;
  openSideChat.mockReset();
  getOrCreate.mockClear();
  useLayoutStore.setState({
    layout: { top: ['chat'], topFlex: {} },
    run: null,
    sessions: new Map(),
    activeSessionId: 'parent-1',
  });
});

it.each([
  ['draft', { id: '__LOCALID_1', status: 'new' }],
  ['archived', { id: 'parent-1', status: 'archived' }],
])('renders nothing for a %s thread', (_name, item) => {
  threadListItem = item;
  expect(render(<SideChatToggle />).container).toBeEmptyDOMElement();
});

it.each([
  ['a listed session', { id: 'parent-1', status: 'regular' }],
  ['a session started in this run', { id: '__LOCALID_1', remoteId: 'parent-1', status: 'regular' }],
])('opens a side chat of %s when it has none', (_name, item) => {
  threadListItem = item;
  custom = {};
  render(<SideChatToggle />);
  expect(toggle()).toHaveAttribute('data-side-chat-status', 'none');
  expect(getOrCreate).not.toHaveBeenCalled();

  fireEvent.click(toggle());
  expect(openSideChat).toHaveBeenCalledWith('parent-1', false);
});

it('shows its tab, brings it forward from under another, then hides it, and never opens another side chat', () => {
  render(<SideChatToggle />);
  fireEvent.click(toggle());
  expect(front()).toBe('chat-side-1');
  expect(toggle()).toHaveAttribute('aria-pressed', 'true');

  act(() => void useLayoutStore.getState().addRunTab({ id: 'term', kind: 'terminal', title: 'zsh' }));
  expect(toggle()).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(toggle());
  expect(front()).toBe('chat-side-1');

  fireEvent.click(toggle());
  expect(useLayoutStore.getState().run!.panes.flatMap((pane) => pane.tabs.map((tab) => tab.id))).toEqual(['term']);
  expect(toggle()).toHaveAttribute('aria-pressed', 'false');
  expect(openSideChat).not.toHaveBeenCalled();
});

it('follows the side chat’s shared controller from idle to running to waiting, a gate over a run', () => {
  render(<SideChatToggle />);
  expect(getOrCreate).toHaveBeenCalledWith('side-1', 31415);
  expect(toggle()).toHaveAttribute('data-side-chat-status', 'idle');

  for (const [status, state] of [
    ['running', chatState('running')],
    ['waiting', chatState('running', { req1: { askedAt: 1 } })],
  ] as const) {
    sideChatState = state;
    act(() => listeners.forEach((listener) => listener()));
    expect(toggle()).toHaveAttribute('data-side-chat-status', status);
  }
  expect(toggle()).toHaveAccessibleName('Side chat needs you');
  expect(toggle()).toHaveTextContent('Needs you');
  expect(toggle().querySelector('svg')).not.toHaveClass('animate-pulse');
});

it('needs you while the side chat waits for an app to be approved on the Mac', () => {
  computer.notice = { kind: 'waiting' };
  render(<SideChatToggle />);
  expect(toggle()).toHaveAccessibleName('Side chat needs you');
});
