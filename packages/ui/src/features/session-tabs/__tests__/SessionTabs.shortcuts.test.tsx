/**
 * Session-tab shortcuts (⌘1…⌘9, ⌃Tab / ⌃⇧Tab, ⌘⇧\, ⌘\), mounted with the real
 * dispatcher and shortcut actions the way `ChatSurface` mounts them. ⌘⇧\ is
 * proven against the SAME workspace tab the tab's context menu produces.
 */
import { act, fireEvent, render as rtlRender, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssistantClient } from '@assistant-ui/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useLayoutStore } from '@/store/layout';
import { useIndexHintsStore } from '@/features/shortcuts/index-hints';
import { useSessionTabsStore } from '../store';
import { auiClient } from './aui-mock';
import { resetTabs, seedStrip, switchToThread } from './harness';

vi.mock('@/features/shortcuts/platform', () => ({ isMacPlatform: () => true }));
vi.mock('@assistant-ui/react', async (orig) => (await import('./aui-mock')).mockAui(await orig()));
vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({ projects: [], loading: false, reloadProjects: () => {} }),
}));
vi.mock('@/features/sessions/new-thread/use-start-new-session', () => ({ useStartNewSession: () => vi.fn() }));
vi.mock('@/features/sessions/use-fork-chat', () => ({ useForkChat: () => vi.fn() }));
vi.mock('@/features/side-chat/use-open-side-chat', () => ({ useOpenSideChat: () => vi.fn() }));

import { useShortcutDispatcher } from '@/features/shortcuts/use-shortcut-dispatcher';
import { useConversationShortcuts } from '@/features/workspace-chat/use-conversation-shortcuts';
import { useSessionTabShortcuts } from '../use-session-tab-shortcuts';
import { SessionTabs } from '../SessionTabs';

/** Mirrors ChatSurface: the dispatcher, the shortcut actions, and the strip. */
function Harness({ chatVisible = true }: { chatVisible?: boolean }) {
  useShortcutDispatcher();
  useConversationShortcuts(auiClient as unknown as AssistantClient);
  useSessionTabShortcuts();
  return chatVisible ? <SessionTabs /> : null;
}

const render = (chatVisible = true) => rtlRender(<Harness chatVisible={chatVisible} />, { wrapper: TooltipProvider });

const session = (id: string) => ({ id, remoteId: id, status: 'regular', custom: { projectId: 'proj-1' }, title: id });
const SESSIONS = [session('chat-a'), session('chat-b'), session('chat-c')];
const DRAFT = '__LOCALID_1';

/** Three tabs pinned in strip order (a, b, c), the given one active. */
const seedThreeTabs = (active: string) => seedStrip(SESSIONS, active, ['chat-a', 'chat-b', 'chat-c']);

const opened = () => useLayoutStore.getState().run?.panes.flatMap((pane) => pane.tabs.map((tab) => tab.chatId)) ?? [];
const emptyWorkspace = () =>
  useLayoutStore.setState({
    layout: { top: ['chat'], topFlex: {} },
    run: null,
    sessions: new Map(),
    activeSessionId: 'chat-a',
  });

const press = {
  index: (digit: number) => fireEvent.keyDown(window, { code: `Digit${digit}`, metaKey: true }),
  next: () => fireEvent.keyDown(window, { code: 'Tab', ctrlKey: true }),
  prev: () => fireEvent.keyDown(window, { code: 'Tab', ctrlKey: true, shiftKey: true }),
  openBeside: () =>
    act(() => void fireEvent.keyDown(window, { code: 'Backslash', key: '|', metaKey: true, shiftKey: true })),
  closeBeside: () => act(() => void fireEvent.keyDown(window, { code: 'Backslash', key: '\\', metaKey: true })),
};

beforeEach(() => {
  resetTabs();
  emptyWorkspace();
  useIndexHintsStore.setState({ revealed: false });
});

it.each<[string, string[], string, () => void, string[]]>([
  // name, open tabs, active, press → switched to
  ['⌘1 activates the first tab', ['chat-a', 'chat-b', 'chat-c'], 'chat-b', () => press.index(1), ['chat-a']],
  ['⌘5 past the last tab switches nothing', ['chat-a', 'chat-b', 'chat-c'], 'chat-a', () => press.index(5), []],
  ['⌃Tab from the middle goes right', ['chat-a', 'chat-b', 'chat-c'], 'chat-b', press.next, ['chat-c']],
  ['⌃Tab from the last tab wraps to the first', ['chat-a', 'chat-b', 'chat-c'], 'chat-c', press.next, ['chat-a']],
  ['⌃⇧Tab from the first tab wraps to the last', ['chat-a', 'chat-b', 'chat-c'], 'chat-a', press.prev, ['chat-c']],
  ['⌃Tab with one tab switches nothing', ['chat-a'], 'chat-a', press.next, []],
])('%s, with the strip unmounted in Workspace-only mode', (_, tabIds, active, keys, switched) => {
  seedStrip(SESSIONS, active, tabIds);
  render(false);
  expect(screen.queryByRole('tablist')).toBeNull();

  keys();

  expect(switchToThread.mock.calls).toEqual(switched.map((id) => [id]));
});

describe('⌘⇧\\ — open the next tab in the workspace (AC 12)', () => {
  it('opens the same tab as the context menu’s Open in Workspace', () => {
    seedThreeTabs('chat-a');
    render();
    fireEvent.contextMenu(screen.getByTestId('session-tab-chat-b'));
    fireEvent.click(screen.getByTestId('session-tab-ctx-open-workspace'));
    const fromMenu = useLayoutStore.getState().run!.panes[0]!.tabs;

    act(emptyWorkspace);
    press.openBeside();

    expect(useLayoutStore.getState().run!.panes[0]!.tabs).toEqual(fromMenu);
    expect(opened()).toEqual(['chat-b']);
  });

  it('opens another each time, and stops when there is none left', () => {
    seedThreeTabs('chat-a');
    render();

    press.openBeside();
    press.openBeside();
    press.openBeside();

    expect(opened()).toEqual(['chat-b', 'chat-c']);
  });

  it.each<[string, () => void]>([
    ['only one session is open', () => seedStrip([SESSIONS[0]!], 'chat-a', ['chat-a'])],
    [
      'the conversation is an unsent draft',
      () => {
        seedStrip([SESSIONS[1]!, { id: DRAFT, status: 'new' }], DRAFT, ['chat-b']);
        useSessionTabsStore.setState({ draftId: DRAFT });
      },
    ],
  ])('is inert when %s', (_, seed) => {
    seed();
    render();

    press.openBeside();

    expect(opened()).toEqual([]);
  });
});

describe('⌘\\ — close the chat in the workspace', () => {
  it('takes the front chat tab away and keeps the session', () => {
    seedThreeTabs('chat-a');
    render();
    press.openBeside();

    press.closeBeside();

    expect(opened()).toEqual([]);
    expect(useLayoutStore.getState().layout.top).toEqual(['chat']);
    expect(useSessionTabsStore.getState().tabIds).toContain('chat-b');
  });

  it('leaves a terminal in front alone', () => {
    seedThreeTabs('chat-a');
    render();
    act(() => void useLayoutStore.getState().addRunTab({ id: 'term-1', kind: 'terminal', title: 'zsh' }));

    press.closeBeside();

    expect(useLayoutStore.getState().run!.panes[0]!.tabs.map((tab) => tab.id)).toEqual(['term-1']);
  });
});

it('numbers each tab with the ⌘N that reaches it, only while the modifier is held', () => {
  // The WIRING, not the reveal timing (index-hints.test.ts owns that).
  const hints = () =>
    screen
      .queryAllByTestId(/^session-tab-hint-/)
      .map((el) => el.textContent)
      .join('');
  seedThreeTabs('chat-a');
  render();
  expect(hints()).toBe('');

  act(() => useIndexHintsStore.setState({ revealed: true }));
  expect(hints()).toBe('123');
  expect(screen.getByTestId('session-tab-hint-chat-b').textContent).toBe('2');

  press.index(2);
  expect(switchToThread).toHaveBeenCalledWith('chat-b');
});
