/**
 * SessionTabs — the tab's right-click menu and the ⌘-click gesture it mirrors:
 * opening a session in the workspace without switching (W9), Keep Open, Fork
 * (AC 17), Open Side Chat (todo #344), the surface-wide Hide Chat, and Close.
 */
import { fireEvent, render as rtlRender, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useAdaptersStore } from '@/store/adapters';
import { useLayoutStore } from '@/store/layout';
import { useSessionTabsStore } from '../store';
import { resetTabs, seedStrip, switchToThread, type Item } from './harness';

const spies = vi.hoisted(() => ({ newSession: vi.fn(), fork: vi.fn(), openSideChat: vi.fn() }));
vi.mock('@assistant-ui/react', async (orig) => (await import('./aui-mock')).mockAui(await orig()));
vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({ projects: [], loading: false, reloadProjects: () => {} }),
}));
vi.mock('@/features/sessions/use-fork-chat', () => ({ useForkChat: () => spies.fork }));
vi.mock('@/features/side-chat/use-open-side-chat', () => ({ useOpenSideChat: () => spies.openSideChat }));
vi.mock('@/features/sessions/new-thread/use-start-new-session', () => ({ useStartNewSession: () => spies.newSession }));

import { SessionTabs } from '../SessionTabs';

const render = () => rtlRender(<SessionTabs />, { wrapper: TooltipProvider });

const adapter = (id: string, fork: boolean): AdapterInfo => ({
  id,
  name: id,
  description: '',
  installed: true,
  models: [],
  capabilities: { planMode: true, fork },
});
const FORKABLE = { adapterId: 'claude', vendorSessionId: 'sess-1', isRunning: false, hasPending: false };
const SESSIONS: Item[] = [
  { id: 'chat-a', remoteId: 'chat-a', status: 'regular', custom: FORKABLE, title: 'Fix the parser' },
  { id: 'chat-b', remoteId: 'chat-b', status: 'regular', custom: { ...FORKABLE, adapterId: 'codex' }, title: 'Docs' },
  { id: 'chat-p', remoteId: 'chat-p', status: 'regular', custom: { projectId: 'proj-2' }, title: 'Peek at history' },
];
const DRAFT = '__LOCALID_1';

/** Pinned a + b, previewing p. */
function seed(active: string | null): void {
  seedStrip(SESSIONS, active, ['chat-a', 'chat-b'], 'chat-p');
  useLayoutStore.setState({ activeSessionId: active });
}

const tab = (id: string) => screen.getByTestId(`session-tab-${id}`);
const item = (action: string) => screen.getByTestId(`session-tab-ctx-${action}`);
const cmdClick = (id: string) => fireEvent.click(tab(id), { metaKey: true });
const rightClick = (id: string) => fireEvent.contextMenu(tab(id));
const opened = () => useLayoutStore.getState().run?.panes.flatMap((pane) => pane.tabs.map((t) => t.chatId)) ?? [];

beforeEach(() => {
  resetTabs();
  Object.values(spies).forEach((spy) => spy.mockReset());
  useAdaptersStore.setState({ byId: { claude: adapter('claude', true), codex: adapter('codex', false) } });
  useLayoutStore.setState({
    layout: { top: ['chat'], topFlex: {} },
    run: null,
    sessions: new Map(),
    activeSessionId: null,
  });
});

it.each<[string, string, string[]]>([
  ['a pinned session', 'chat-b', ['open-workspace', 'fork', 'side-chat', 'hide-chat', 'close']],
  ['the preview', 'chat-p', ['open-workspace', 'keep-open', 'fork', 'side-chat', 'hide-chat', 'close']],
  ['a draft, which has no side chat', DRAFT, ['open-workspace', 'fork', 'hide-chat', 'close']],
])('orders the menu of %s', (_, id, actions) => {
  seed('chat-a');
  useSessionTabsStore.setState({ draftId: DRAFT });
  render();

  rightClick(id);

  expect(screen.getAllByRole('menuitem').map((el) => el.getAttribute('data-testid')?.slice(16))).toEqual(actions);
});

it.each<[string, string, boolean, string[][]]>([
  ['an adapter without fork', 'chat-b', true, []],
  ['an idle Claude chat with a provider session', 'chat-a', false, [['chat-a']]],
])('Fork on %s (disabled: %s)', (_, id, disabled, calls) => {
  seed('chat-a');
  render();

  rightClick(id);
  expect(item('fork').hasAttribute('data-disabled')).toBe(disabled);
  fireEvent.click(item('fork'));

  expect(spies.fork.mock.calls).toEqual(calls);
});

it('opens a side chat for the tab', () => {
  seed('chat-a');
  render();

  rightClick('chat-b');
  fireEvent.click(item('side-chat'));

  expect(spies.openSideChat).toHaveBeenCalledWith('chat-b');
});

it.each<[string, Array<'chat' | 'workspace'>, boolean, string[]]>([
  ['disables Hide Chat while chat is the last lit surface', ['chat'], true, ['chat']],
  ['hides the chat surface while another is lit', ['chat', 'workspace'], false, ['workspace']],
])('%s', (_, top, disabled, after) => {
  seed('chat-a');
  useLayoutStore.setState({ layout: { top, topFlex: {} } });
  render();

  rightClick('chat-b');
  expect(item('hide-chat').hasAttribute('data-disabled')).toBe(disabled);
  fireEvent.click(item('hide-chat'));

  expect(useLayoutStore.getState().layout.top).toEqual(after);
});

it('⌘-click opens a session beside the conversation without switching, once per session', () => {
  seed('chat-a');
  render();

  cmdClick('chat-p');
  expect(opened()).toEqual(['chat-p']);
  expect(useLayoutStore.getState().layout.top).toEqual(['chat', 'workspace']);

  cmdClick('chat-b');
  cmdClick('chat-p');
  expect(opened()).toEqual(['chat-p', 'chat-b']);
  expect(useLayoutStore.getState().run!.panes[0]!.active).toBe('chat-chat-p');
  expect(switchToThread).not.toHaveBeenCalled();
});

it.each<[string, string, string, string[]]>([
  // name, active, clicked → switched to
  ['the conversation is an unsent draft', DRAFT, 'chat-b', ['chat-b']],
  ['the clicked tab is a draft', 'chat-a', DRAFT, [DRAFT]],
  ['the clicked tab is the active one', 'chat-a', 'chat-a', []],
])('⌘-click opens nothing when %s', (_, active, clicked, switched) => {
  seedStrip([...SESSIONS, { id: DRAFT, status: 'new' }], active, ['chat-a', DRAFT, 'chat-b']);
  render();

  cmdClick(clicked);

  expect(opened()).toEqual([]);
  expect(switchToThread.mock.calls).toEqual(switched.map((id) => [id]));
});

it('a plain click switches the conversation and opens nothing', () => {
  seed('chat-a');
  render();

  fireEvent.click(tab('chat-p'));

  expect(switchToThread).toHaveBeenCalledWith('chat-p');
  expect(opened()).toEqual([]);
});

it('Open in Workspace is disabled on the conversation itself', () => {
  seed('chat-a');
  render();

  rightClick('chat-a');

  expect(item('open-workspace')).toHaveAttribute('data-disabled');
});

it('Open in Workspace works like ⌘-click', () => {
  seed('chat-a');
  render();

  rightClick('chat-p');
  fireEvent.click(item('open-workspace'));

  expect(opened()).toEqual(['chat-p']);
});

it('Close takes the same path as the ✕', () => {
  seed('chat-a');
  render();

  rightClick('chat-p');
  fireEvent.click(item('close'));

  expect(useSessionTabsStore.getState().previewId).toBeNull();
});

it('closing a session tab leaves the same session’s workspace tab alone', () => {
  seed('chat-a');
  render();
  cmdClick('chat-b');

  fireEvent.click(screen.getByTestId('session-tab-close-chat-b'));

  expect(useSessionTabsStore.getState().tabIds).toEqual(['chat-a']);
  expect(opened()).toEqual(['chat-b']);
});
