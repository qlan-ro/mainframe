// @vitest-environment jsdom
/** Which activations bring Chats forward, on the real thread list: a pick does, reopening the last chat of a worker doesn't. */
import { act, render, waitFor } from '@testing-library/react';
import { useEffect, useMemo, type FC } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  AssistantRuntimeProvider,
  useAui,
  useExternalStoreRuntime,
  useRemoteThreadListRuntime,
} from '@assistant-ui/react';
import type { AssistantClient, AssistantRuntime, ThreadMessage } from '@assistant-ui/react';
import type { Chat } from '@qlan-ro/mainframe-types';

const { listChats } = vi.hoisted(() => ({ listChats: vi.fn() }));
vi.mock('@/lib/daemon/ws-client', () => ({
  daemonWs: { connected: true, onEvent: () => () => {}, subscribeConnection: () => () => {} },
}));
vi.mock('@/lib/api/chats', () => ({ listChats, chatExists: vi.fn(async () => true), getChat: vi.fn() }));

import { makeChatsRemoteAdapter } from '@/features/sessions/runtime/chats-remote-adapter';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { resetSessionListLoadState } from '@/features/sessions/runtime/list-load-state';
import { useSessionListRouter } from '@/features/sessions/ws/use-session-list-router';
import { useLastSessionStore } from '@/store/last-session';
import { useUiPrefs, type SidebarView } from '@/store/ui-prefs';
import { useReturnToChatsOnActivate } from '../use-return-to-chats-on-activate';

const chat = (id: string) =>
  ({
    id,
    adapterId: 'claude',
    projectId: 'p',
    title: id,
    status: 'active',
    displayStatus: 'idle',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
  }) as Chat;

const held: { client?: AssistantClient } = {};
const useThread = (): AssistantRuntime =>
  useExternalStoreRuntime<ThreadMessage>({ isRunning: false, messages: [], onNew: async () => {} });
const Shell = () => {
  const client = useAui();
  useEffect(() => void (held.client = client), [client]);
  useSessionListRouter();
  useReturnToChatsOnActivate();
  return null;
};
/** What a switch of worker mounts afresh. */
const Worker: FC = () => {
  const adapter = useMemo(() => makeChatsRemoteAdapter(1), []);
  return (
    <DaemonPortProvider port={1}>
      <AssistantRuntimeProvider runtime={useRemoteThreadListRuntime({ runtimeHook: useThread, adapter })}>
        <Shell />
      </AssistantRuntimeProvider>
    </DaemonPortProvider>
  );
};

const active = () => held.client?.threads.getState().mainThreadId;
const view = () => useUiPrefs.getState().sidebarView;
const arriveOn = async (sidebarView: SidebarView) => {
  useUiPrefs.setState({ sidebarView });
  render(<Worker />);
  await waitFor(() => expect(active()).toBe('last'));
};

beforeEach(() => {
  resetSessionListLoadState();
  listChats.mockReset().mockResolvedValue([chat('last'), chat('other')]);
  useLastSessionStore.setState({ lastSessionId: 'last' });
});

it.each<SidebarView>(['settings', 'tasks'])('reopens the last chat behind %s', async (shown) => {
  await arriveOn(shown);
  expect(view()).toBe(shown);
});

it.each<[string, () => unknown]>([
  ['opening another chat', () => held.client!.threads.switchToThread('other')],
  ['starting a session', () => held.client!.threads.switchToNewThread()],
])('%s brings Chats forward', async (_name, pick) => {
  await arriveOn('settings');
  await act(async () => void pick());
  await waitFor(() => expect(view()).toBe('chats'));
});
