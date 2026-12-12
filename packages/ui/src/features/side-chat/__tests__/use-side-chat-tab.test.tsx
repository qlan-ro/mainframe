/**
 * A side chat and its workspace tab, including the upgrade from the panel that
 * used to sit beside the thread: one that was showing opens as a tab, one that
 * was folded away stays closed.
 */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useSessionListLoadState } from '@/features/sessions/runtime/list-load-state';
import { useLayoutStore } from '@/store/layout';
import type { RunTab } from '@/store/run-pane';
import { __resetSideChatRegistryForTests, registerSideChat } from '../side-chat-ids';
import { claimFirstOpen } from '../side-chat-tab-store';

let chatConfig: { id: string; sideChatId?: string | null } | null = null;
vi.mock('@/features/chat/runtime/chat-extras', () => ({
  useChatExtras: () => (chatConfig ? { state: { chatConfig } } : undefined),
}));
const keptAttached = vi.fn();
vi.mock('@/features/workspace-chat/use-conversation-thread', () => ({
  useKeepAttached: (controller: unknown) => keptAttached(controller),
}));
let gatePending = false;
vi.mock('../use-side-chat-controller', () => ({
  useSideChatController: (id: string | null | undefined) => (id == null ? null : `controller:${id}`),
  useOptionalControllerState: (controller: unknown) => (controller == null ? null : { gatePending }),
  hasPendingGate: (state: { gatePending: boolean }) => state.gatePending,
}));

import { useSideChatTab } from '../use-side-chat-tab';

const PARENT = 'parent-1';
const FOLD_KEY = `mf:side-chat-collapsed:${PARENT}`;
const SIDE_TAB: RunTab = { id: 'chat-side-1', kind: 'chat', title: 'Side chat', chatId: 'side-1', role: 'side' };
const TERMINAL: RunTab = { id: 'term', kind: 'terminal', title: 'zsh' };
const layout = () => useLayoutStore.getState();
const open = () => layout().run?.panes.flatMap((pane) => pane.tabs.map((tab) => tab.chatId ?? tab.id)) ?? [];
const closeSideTab = () => act(() => layout().closeRunTab(layout().run!.panes[0]!.id, 'chat-side-1'));

/** `show` re-renders with the parent's config as the daemon now reports it. */
function follow(parent: string | null = PARENT) {
  const view = renderHook(({ id }) => useSideChatTab({ parentChatId: id, sessionId: id }), {
    initialProps: { id: parent },
  });
  const show = (config = chatConfig) => {
    chatConfig = config;
    view.rerender({ id: config?.id ?? null });
  };
  return { ...view, show };
}

beforeEach(() => {
  chatConfig = { id: PARENT, sideChatId: 'side-1' };
  gatePending = false;
  keptAttached.mockClear();
  localStorage.clear();
  document.body.innerHTML = '';
  __resetSideChatRegistryForTests();
  registerSideChat('side-1', PARENT);
  useSessionListLoadState.setState({ loaded: true });
  useLayoutStore.setState({
    layout: { top: ['chat'], topFlex: {} },
    run: null,
    sessions: new Map(),
    activeSessionId: PARENT,
  });
});

it.each([
  ['was showing', null],
  ['had been folded and shown again', 'false'],
])('opens a side chat whose panel %s in front of what the workspace held, and nothing for a draft', (_name, fold) => {
  if (fold !== null) localStorage.setItem(FOLD_KEY, fold);
  layout().addRunTab(TERMINAL);
  chatConfig = null;
  const view = follow(null);
  expect(open()).toEqual(['term']);
  expect(keptAttached).toHaveBeenLastCalledWith(null);

  view.show({ id: PARENT, sideChatId: 'side-1' });
  expect(open()).toEqual(['term', 'side-1']);
  expect(layout().run!.panes[0]!.active).toBe('chat-side-1');
  expect(layout().layout.top).toEqual(['chat', 'workspace']);
});

it('leaves one that was folded away closed but still running, on every visit', () => {
  localStorage.setItem(FOLD_KEY, 'true');
  follow().unmount();
  follow();
  expect(open()).toEqual([]);
  expect(keptAttached).toHaveBeenLastCalledWith('controller:side-1');
});

it('stays closed once the user closed it, on every later visit, unlike a new side chat of the same parent', () => {
  const first = follow();
  closeSideTab();
  first.show();
  expect(open()).toEqual([]);
  first.unmount();

  const second = follow();
  expect(open()).toEqual([]);
  second.show({ id: PARENT, sideChatId: 'side-2' });
  expect(open()).toEqual(['side-2']);
});

it('claims the first open once per session, whatever the stored record held', () => {
  localStorage.setItem('mf:side-chat-tabs', '{');
  expect(claimFirstOpen('s1', 'side', 'parent')).toBe(true);
  expect(claimFirstOpen('s1', 'side', 'parent')).toBe(false);
  expect(claimFirstOpen('s2', 'side', 'parent')).toBe(true);
});

it('holds an old fold in every session showing that side chat, but not against a later one', () => {
  localStorage.setItem(FOLD_KEY, 'true');
  expect(claimFirstOpen('s1', 'side-1', PARENT)).toBe(false);
  expect(claimFirstOpen(PARENT, 'side-1', PARENT)).toBe(false);
  expect(localStorage.getItem(FOLD_KEY)).toBeNull();
  expect(claimFirstOpen(PARENT, 'side-2', PARENT)).toBe(true);
});

it('takes the tab with it when another client discards the side chat', () => {
  follow().show({ id: PARENT, sideChatId: null });
  expect(open()).toEqual([]);
  expect(layout().layout.top).toEqual(['chat']);
});

it('drops a remembered tab whose side chat went while the app was closed, once parent and list have loaded', () => {
  __resetSideChatRegistryForTests();
  useSessionListLoadState.setState({ loaded: false });
  layout().addRunTab(SIDE_TAB);
  chatConfig = null;
  const view = follow();
  expect(open()).toEqual(['side-1']);
  view.show({ id: PARENT, sideChatId: null });
  expect(open()).toEqual(['side-1']);
  act(() => useSessionListLoadState.setState({ loaded: true }));
  expect(open()).toEqual([]);
});

it('keeps the tab of one just opened here, whose parent has not been told yet', () => {
  chatConfig = { id: PARENT, sideChatId: null };
  const view = follow();
  act(() => layout().addSessionTab(PARENT, SIDE_TAB));
  view.show();
  expect(open()).toEqual(['side-1']);
});

it('keeps the tab when the conversation moves to a parent that has none', () => {
  // The conversation changes first; the workspace follows a commit later.
  follow().show({ id: 'parent-2', sideChatId: null });
  expect(open()).toEqual(['side-1']);
  act(() => layout().setActiveSession('parent-2'));
  act(() => layout().setActiveSession(PARENT));
  expect(open()).toEqual(['side-1']);
});

it.each([
  ['comes to the front, reopened if it was closed', '', 'chat-side-1'],
  ['leaves the workspace to a keyboard already in it', '<div data-surface="workspace"><button></button></div>', 'term'],
])('one waiting on the user %s', (_name, focused, front) => {
  const view = follow();
  closeSideTab();
  act(() => void layout().addRunTab(TERMINAL));
  document.body.innerHTML = focused;
  document.querySelector('button')?.focus();
  gatePending = true;
  view.show();
  expect(layout().run!.panes[0]!.active).toBe(front);
});
