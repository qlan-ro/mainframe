/** ⌘W, ⌃⇥ and ⌃⇧⇥ over the chats opened in this run. Going back must never close, drop or lose one. */
import type { ReactNode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

interface Item {
  id: string;
  remoteId?: string;
  status: string;
  custom?: object;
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
    tabMenu: undefined as ((to: 'previous' | 'next') => void) | undefined,
    inFront: false,
  };
});
vi.mock('@assistant-ui/react', () => ({ useAui: () => ({ threads: app.threads }), useAuiState: app.use }));
vi.mock('@/features/shortcuts/platform', () => ({ isMacPlatform: () => true }));

import { getDraftConfig, setDraftConfig, useDraftConfigStore } from '@/features/sessions/runtime/draft-config';
import { useShortcutDispatcher } from '@/features/shortcuts/use-shortcut-dispatcher';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { useLayoutStore } from '@/store/layout';
import { recentIds, useRecentChats } from '../recent-chats';
import { useRecentChatNavigation } from '../use-recent-chats';

function App({ overlay }: { overlay?: 'dialog-overlay' | 'alert-dialog-overlay' }) {
  useShortcutDispatcher();
  useRecentChatNavigation();
  return overlay ? <div data-slot={overlay} data-state="open" /> : null;
}

const DRAFT = '__LOCALID_1';
const chat = (id: string, status = 'regular'): Item => ({ id, remoteId: id, status });
const onScreen = () => app.get().mainThreadId;
const visit = (...ids: string[]) => ids.forEach((id) => act(() => app.set({ mainThreadId: id })));
const closeKey = () => act(() => app.closeMenu!());
const tabKey = (shiftKey = false) =>
  act(() => void fireEvent.keyDown(window, { code: 'Tab', key: 'Tab', ctrlKey: true, shiftKey }));

afterEach(() => {
  vi.restoreAllMocks();
  app.inFront = false;
  resetHostForTesting();
});
beforeEach(() => {
  setHostForTesting(
    Object.assign(new FakeHostBridge(), {
      menu: {
        onCloseTab: async (handler: () => void) => {
          app.closeMenu = handler;
          return () => (app.closeMenu = undefined);
        },
        onWorkspaceTab: async (handler: (to: 'previous' | 'next') => void) => {
          app.tabMenu = handler;
          return () => (app.tabMenu = undefined);
        },
      },
      isInFront: async () => app.inFront,
    }),
  );
  useRecentChats.setState({ chats: [] });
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

it('steps over the original of a chat that moved', () => {
  const moved = { to: 'worker:s', chatId: 'copy' };
  app.set({ threadItems: [chat('a'), { ...chat('b'), custom: { moved } }, chat('c')] });
  render(<App />);
  visit('b', 'c');
  closeKey();
  expect(onScreen()).toBe('a');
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
  expect(recentIds()).toEqual(['sent', 'a']);
  closeKey();
  expect(onScreen()).toBe('a');
  closeKey();
  expect(onScreen()).toBe(DRAFT);
});

it.each<[string, Item[], 'dialog-overlay' | 'alert-dialog-overlay' | undefined]>([
  ['a dialog is open', [chat('a'), chat('b')], 'dialog-overlay'],
  ['an alert dialog is open', [chat('a'), chat('b')], 'alert-dialog-overlay'],
  ['the other chat was archived', [chat('a', 'archived'), chat('b')], undefined],
  ['the other chat is gone', [chat('b')], undefined],
])('⌘W stays put when %s', (_, threadItems, overlay) => {
  render(<App overlay={overlay} />);
  visit('b');
  act(() => app.set({ threadItems }));
  closeKey();
  expect(onScreen()).toBe('b');
});

it('⌘W goes back with the session panel open, as ⌃⇥ does', () => {
  render(
    <>
      <App />
      <div role="dialog" data-state="open" />
    </>,
  );
  visit('b');
  closeKey();
  expect(onScreen()).toBe('a');
});

it('⌘W skips a new session nothing was chosen for', () => {
  app.set({ mainThreadId: DRAFT, threadItems: [chat('a'), { id: DRAFT, status: 'new' }] });
  render(<App />);
  visit('a');
  closeKey();
  expect(onScreen()).toBe('a');
});

it('steps through the focused workspace and asks before closing a terminal', async () => {
  const { useConfirmBridge } = await import('@/lib/confirm-bridge');
  const tabs = [
    { id: 'one', kind: 'code' as const, title: 'one.ts' },
    { id: 'shell', kind: 'terminal' as const, title: 'shell' },
  ];
  useLayoutStore.setState({ run: { dir: 'v', flex: [1], panes: [{ id: 'pane', active: 'one', tabs }] } });
  const pane = () => useLayoutStore.getState().run!.panes[0]!;
  const { getByRole } = render(
    <>
      <App />
      <div data-workspace-pane="pane">
        <input />
      </div>
    </>,
  );
  visit('b');
  const input = getByRole('textbox');
  input.focus();
  fireEvent.keyDown(input, { metaKey: true, shiftKey: true, code: 'BracketRight' });
  expect(pane().active).toBe('shell');
  closeKey();
  expect(useConfirmBridge.getState().pending?.title).toBe('Close terminal?');
  await act(async () => useConfirmBridge.getState().resolve(false));
  expect(pane().tabs).toHaveLength(2);
  fireEvent.keyDown(input, { metaKey: true, shiftKey: true, code: 'BracketLeft' });
  closeKey();
  expect(pane().tabs.map((t) => t.id)).toEqual(['shell']);
  expect(onScreen()).toBe('b');
});

/** A pane as the app draws it: closing a tab takes its pill and its focused body away. */
function Pane({ body = <input aria-label="body" /> }: { body?: ReactNode }) {
  const pane = useLayoutStore((s) => s.run?.panes[0]);
  if (!pane) return null;
  return (
    <div data-workspace-pane={pane.id}>
      {pane.tabs.map(({ id }) => (
        <div key={id} role="tab" tabIndex={-1} aria-selected={id === pane.active} aria-label={id} />
      ))}
      <div key={pane.active}>{body}</div>
    </div>
  );
}
const openTabs = (kind: 'code' | 'url') => {
  const tabs = ['one', 'two', 'three'].map((id) => ({ id, kind, title: id }));
  act(() => useLayoutStore.setState({ run: { dir: 'v', flex: [1], panes: [{ id: 'pane', active: 'one', tabs }] } }));
};
const openIds = () => useLayoutStore.getState().run?.panes[0]?.tabs.map(({ id }) => id);
const nextFrame = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => done())));

it('⌘W twice closes two tabs, though each close takes the focused editor away', async () => {
  openTabs('code');
  render(
    <>
      <App />
      <Pane />
    </>,
  );
  visit('b');
  screen.getByLabelText('body').focus();
  closeKey();
  await nextFrame();
  expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'two' }));
  closeKey();
  await nextFrame();
  expect(openIds()).toEqual(['three']);
  expect(onScreen()).toBe('b');
});

it('⌘W closes a web page that has the keyboard, and goes back a chat once the app’s own part has it', async () => {
  openTabs('url');
  app.inFront = true;
  render(
    <>
      <App />
      <Pane body={null} />
    </>,
  );
  visit('b');
  vi.spyOn(document, 'hasFocus').mockReturnValue(false);
  await act(async () => void fireEvent.blur(window));
  closeKey();
  expect(openIds()).toEqual(['two', 'three']);
  expect(onScreen()).toBe('b');
  await nextFrame();
  act(() => (document.activeElement as HTMLElement).blur());
  fireEvent.focus(window);
  closeKey();
  expect(onScreen()).toBe('a');
});

it('⇧⌘] and ⇧⌘[ step through the tabs from the native menu, the only place they arrive while a web page has the keyboard', async () => {
  openTabs('url');
  app.inFront = true;
  render(
    <>
      <App />
      <Pane body={null} />
    </>,
  );
  const active = () => useLayoutStore.getState().run!.panes[0]!.active;
  act(() => app.tabMenu!('next'));
  expect(active()).toBe('one');
  vi.spyOn(document, 'hasFocus').mockReturnValue(false);
  await act(async () => void fireEvent.blur(window));
  act(() => app.tabMenu!('next'));
  expect(active()).toBe('two');
  act(() => app.tabMenu!('previous'));
  expect(active()).toBe('one');
});
