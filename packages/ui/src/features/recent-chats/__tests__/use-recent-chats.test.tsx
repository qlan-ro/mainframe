/** ⌘W, ⌃⇥ and ⌃⇧⇥ over the chats opened in this run. Going back must never close, drop or lose one. */
import { act, fireEvent, render } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

interface Item {
  id: string;
  remoteId?: string;
  status: string;
}
const app = await vi.hoisted(async () => {
  const { useSyncExternalStore } = await import('react');
  let state = { mainThreadId: '', threadItems: [] as Item[] };
  const listeners = new Set<() => void>();
  const set = (next: Partial<typeof state>) => {
    state = { ...state, ...next };
    listeners.forEach((listener) => listener());
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  return {
    set,
    get: () => state,
    threads: { getState: () => state, switchToThread: (id: string) => set({ mainThreadId: id }) },
    use: <T,>(select: (s: { threads: typeof state }) => T) =>
      useSyncExternalStore(subscribe, () => select({ threads: state })),
    closeMenu: undefined as (() => void) | undefined,
  };
});
vi.mock('@assistant-ui/react', () => ({ useAui: () => ({ threads: app.threads }), useAuiState: app.use }));
vi.mock('@/features/shortcuts/platform', () => ({ isMacPlatform: () => true }));
vi.mock('@/lib/tauri/bridge', async (original) => ({
  ...(await original<typeof import('@/lib/tauri/bridge')>()),
  onCloseTabMenu: async (handler: () => void) => {
    app.closeMenu = handler;
    return () => (app.closeMenu = undefined);
  },
}));

import { readPersisted } from '@/features/session-tabs/persisted-tabs';
import { getDraftConfig, setDraftConfig, useDraftConfigStore } from '@/features/sessions/runtime/draft-config';
import { useShortcutDispatcher } from '@/features/shortcuts/use-shortcut-dispatcher';
import { useRecentChats } from '../recent-chats';
import { useRecentChatNavigation } from '../use-recent-chats';

function App({ dialog }: { dialog?: 'dialog' | 'alertdialog' }) {
  useShortcutDispatcher();
  useRecentChatNavigation();
  return dialog ? <div role={dialog} data-state="open" /> : null;
}

const DRAFT = '__LOCALID_1';
const chat = (id: string, status = 'regular'): Item => ({ id, remoteId: id, status });
const onScreen = () => app.get().mainThreadId;
const visit = (...ids: string[]) => ids.forEach((id) => act(() => app.set({ mainThreadId: id })));
const closeKey = () => act(() => app.closeMenu!());
const tabKey = (shiftKey = false) =>
  act(() => void fireEvent.keyDown(window, { code: 'Tab', key: 'Tab', ctrlKey: true, shiftKey }));

beforeEach(() => {
  useRecentChats.setState({ ids: [] });
  useDraftConfigStore.setState({ drafts: new Map() });
  app.set({ mainThreadId: 'a', threadItems: ['a', 'b', 'c'].map((id) => chat(id)) });
});

it.each([
  ['⌘W', closeKey],
  ['⌃⇥', () => tabKey()],
])('%s goes back one chat at a time, then round again', (_, back) => {
  render(<App />);
  visit('b', 'c');
  const seen = [1, 2, 3].map(() => {
    back();
    return onScreen();
  });
  expect(seen).toEqual(['b', 'a', 'c']);
});

it('⌃⇧⇥ undoes a step back', () => {
  render(<App />);
  visit('b', 'c');
  closeKey();
  closeKey();
  expect(onScreen()).toBe('a');
  tabKey(true);
  expect(onScreen()).toBe('b');
  tabKey(true);
  expect(onScreen()).toBe('c');
});

it.each([
  ['in the thread list', [chat('a'), { id: DRAFT, status: 'new' }]],
  ['not in the thread list', [chat('a')]],
])('leaves an unsent new session %s as it was, and comes back to it', (_, threadItems) => {
  const draft = { projectId: 'p', adapterId: 'claude' };
  setDraftConfig(DRAFT, draft);
  app.set({ threadItems });
  render(<App />);
  visit(DRAFT);
  closeKey();
  expect(onScreen()).toBe('a');
  expect(getDraftConfig(DRAFT)).toEqual(draft);
  closeKey();
  expect(onScreen()).toBe(DRAFT);
});

it('knows a sent draft by its chat, so it is one stop and not two', () => {
  app.set({ threadItems: [chat('a'), { id: DRAFT, status: 'new' }] });
  render(<App />);
  visit(DRAFT);
  act(() => app.set({ threadItems: [chat('a'), { id: DRAFT, remoteId: 'sent', status: 'regular' }] }));
  expect(useRecentChats.getState().ids).toEqual(['sent', 'a']);
  closeKey();
  expect(onScreen()).toBe('a');
  closeKey();
  expect(onScreen()).toBe(DRAFT);
});

it('keeps every visited chat in the session list after going back, but no unsent one', () => {
  app.set({ threadItems: [chat('a'), chat('b'), { id: DRAFT, status: 'new' }] });
  render(<App />);
  visit('b', DRAFT);
  closeKey();
  expect([...readPersisted().ids].sort()).toEqual(['a', 'b']);
});

it.each<[string, Item[], 'dialog' | 'alertdialog' | undefined]>([
  ['a dialog is open', [chat('a'), chat('b')], 'dialog'],
  ['an alert dialog is open', [chat('a'), chat('b')], 'alertdialog'],
  ['the other chat was archived', [chat('a', 'archived'), chat('b')], undefined],
  ['the other chat is gone', [chat('b')], undefined],
])('⌘W stays put when %s', (_, threadItems, dialog) => {
  render(<App dialog={dialog} />);
  visit('b');
  act(() => app.set({ threadItems }));
  closeKey();
  expect(onScreen()).toBe('b');
});

it('⌘W skips a new session nothing was chosen for', () => {
  app.set({ mainThreadId: DRAFT, threadItems: [chat('a'), { id: DRAFT, status: 'new' }] });
  render(<App />);
  visit('a');
  closeKey();
  expect(onScreen()).toBe('a');
});
