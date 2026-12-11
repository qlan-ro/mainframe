/**
 * useSessionTabsSync — upgrade from split chats (W9). A v3 payload holds the
 * open pair's `zones`; v4 has none. Each member's workspace gets the other as a
 * chat tab, once, and the pair is dropped from storage.
 */
import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useLayoutStore } from '@/store/layout';
import type { RunTab } from '@/store/run-pane';
import { useSessionTabsStore } from '../store';
import { aui, persist, readPersisted, resetTabs, settledList, switchToThread } from './harness';

vi.mock('@assistant-ui/react', async (orig) => (await import('./aui-mock')).mockAui(await orig()));

import { useSessionTabsSync } from '../use-session-tabs-sync';

const SESSION_A = { id: 'chat-a', status: 'regular', custom: {}, title: 'Fix the parser' };
const SESSION_B = { id: 'chat-b', status: 'regular', custom: {}, title: 'Write the docs' };
/** A session created THIS run: it answers to a local id but has a remote one. */
const SESSION_LOCAL_B = { id: '__LOCALID_5', status: 'regular', custom: {}, remoteId: 'chat-b', title: 'Fresh' };
const V3_PAIR = { v: 3, ids: ['chat-a', 'chat-b'], preview: null, zones: ['chat-a', 'chat-b'], zonesFrac: 0.62 };
const NOTHING = { tabs: [], front: null, lit: false };

const render = () => renderHook(() => useSessionTabsSync());
const chatIds = (sessionId: string) => workspaceOf(sessionId).tabs.map((tab) => tab.chatId);

/** What a session's workspace holds once it is the one on screen. */
function workspaceOf(sessionId: string): { tabs: RunTab[]; front: string | null; lit: boolean } {
  useLayoutStore.getState().setActiveSession(sessionId);
  const { run, layout } = useLayoutStore.getState();
  return {
    tabs: run?.panes.flatMap((pane) => pane.tabs) ?? [],
    front: run?.panes[0]?.active ?? null,
    lit: layout.top.includes('workspace'),
  };
}

beforeEach(() => {
  resetTabs();
  useLayoutStore.setState({
    layout: { top: ['chat'], topFlex: {} },
    run: null,
    sessions: new Map(),
    activeSessionId: null,
  });
});

it('becomes a chat tab, in front, in each member’s workspace, and is written back without the pair', () => {
  persist(V3_PAIR);
  settledList([SESSION_A, SESSION_B]);
  aui.mainThreadId = 'chat-a';

  render();

  const a = workspaceOf('chat-a');
  expect(a).toMatchObject({ lit: true, front: 'chat-chat-b' });
  expect(a.tabs).toEqual([
    {
      id: 'chat-chat-b',
      kind: 'chat',
      title: 'Write the docs',
      chatId: 'chat-b',
      role: 'session',
      // Restored at boot, so its composer leaves focus with the main conversation.
      suppressComposerAutofocus: true,
    },
  ]);
  expect(workspaceOf('chat-b').lit).toBe(true);
  expect(chatIds('chat-b')).toEqual(['chat-a']);
  expect(readPersisted()).toEqual({ v: 4, ids: ['chat-a', 'chat-b'], preview: null });
  expect(switchToThread).not.toHaveBeenCalled();
});

it('keeps what the workspaces already held', () => {
  persist(V3_PAIR);
  settledList([SESSION_A, SESSION_B]);
  useLayoutStore.getState().setActiveSession('chat-a');
  useLayoutStore.getState().addRunTab({ id: 'code-1', kind: 'code', title: 'a.ts', path: 'a.ts' });

  render();

  expect(workspaceOf('chat-a').tabs.map((tab) => tab.id)).toEqual(['code-1', 'chat-chat-b']);
});

it('keeps both members as pinned session tabs, even one whose own tab was not stored', () => {
  persist({ ...V3_PAIR, ids: ['chat-a'], preview: 'chat-b' });
  settledList([SESSION_A, SESSION_B]);
  aui.mainThreadId = 'chat-a';

  render();

  expect(useSessionTabsStore.getState()).toMatchObject({ tabIds: ['chat-a', 'chat-b'], previewId: null });
});

it('names a fork as one', () => {
  persist(V3_PAIR);
  settledList([SESSION_A, { ...SESSION_B, custom: { parentChatId: 'chat-a' } }]);

  render();

  expect(workspaceOf('chat-a').tabs[0]!.role).toBe('fork');
  expect(workspaceOf('chat-b').tabs[0]!.role).toBe('session');
});

it('is keyed by daemon ids, whatever this boot calls the sessions', () => {
  persist(V3_PAIR);
  settledList([SESSION_A, SESSION_LOCAL_B]);

  render();

  expect(chatIds('chat-a')).toEqual(['chat-b']);
  expect(chatIds('chat-b')).toEqual(['chat-a']);
});

it('waits for the real list: nothing is migrated, and nothing lost, while it loads', () => {
  persist(V3_PAIR);
  aui.items = [SESSION_A, SESSION_B];
  const { rerender } = render();
  expect(readPersisted()).toEqual(V3_PAIR);

  settledList([SESSION_A, SESSION_B]);
  rerender();
  expect(chatIds('chat-a')).toEqual(['chat-b']);
});

it.each<[string, unknown, string[]]>([
  [
    'a pair one of whose members is gone',
    { ...V3_PAIR, ids: ['chat-a'], zones: ['chat-a', 'chat-vanished'] },
    ['chat-a'],
  ],
  [
    'a v2 payload, which restores its tabs as before',
    { v: 2, ids: ['chat-a', 'chat-b'], preview: null },
    ['chat-a', 'chat-b'],
  ],
])('migrates nothing for %s', (_, payload, tabIds) => {
  persist(payload);
  settledList([SESSION_A, SESSION_B]);

  render();

  expect(workspaceOf('chat-a')).toEqual(NOTHING);
  expect(useSessionTabsStore.getState().tabIds).toEqual(tabIds);
});
