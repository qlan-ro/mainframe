// @vitest-environment jsdom

/**
 * Integration test — create the daemon chat EXACTLY ONCE on first send.
 *
 * This is the test the original BLOCKER lacked: it mocks NEITHER
 * `@assistant-ui/react` NOR the new-thread coordinator. It mounts the REAL
 * sessions runtime — the same composition AppShell uses
 * (`DaemonPortProvider` → `AssistantRuntimeProvider` fed by
 * `useSessionsThreadList` → `useRemoteThreadListRuntime` → `useChatRuntimeHook`
 * → real per-chat controller + real `createForLocal`) — and stubs ONLY the
 * network boundary (`lib/api/*` + `lib/daemon/ws-client`).
 *
 * The bug: on first send to a `__LOCALID_*` thread BOTH create seams fire for
 * the same thread:
 *   (1) our external-store `onNew`  (use-chat-thread-runtime), and
 *   (2) assistant-ui's native thread-list `initialize` (the seam the library's
 *       `RemoteThreadListHookInstanceManager` drives off the thread's
 *       `"initialize"` event — i.e. `aui.threadListItem.initialize()`).
 * `createForLocal` had no idempotency guard → TWO `POST /api/chats` → two daemon
 * chats. The controller bound to chat #1; aui stamped `item.remoteId` = chat #2
 * → an orphaned empty session.
 *
 * The test drives both seams the way production does —
 * `aui.threads.thread('main').append(...)` (onNew) AND
 * `aui.threads.item('main').initialize()` (the native thread-list seam) —
 * within one act() tick, then asserts:
 *   1. `createChat` (the lib/api fn) is called EXACTLY ONCE.
 *   2. The id the controller sends the first message to (its `daemonId`, read
 *      off the captured facade `session/prompt`) === the id aui stamped as
 *      `mainItem.remoteId`. Both seams converge on the SAME chat.
 *   3. The first message targets the real daemon id, never a `__LOCALID_*`.
 *
 * To make a duplicate-create regression unmistakable, the `createChat` stub
 * returns a DIFFERENT id per call (`chat-server-1`, `chat-server-2`, …): a
 * second create would surface as both a count of 2 AND a controller/aui id
 * divergence. Verified manually: against the pre-fix coordinator this test sees
 * `createChat` called twice; against the fix it is called once.
 */
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FC } from 'react';
import type { Chat } from '@qlan-ro/mainframe-types';
import type { AssistantClient } from '@assistant-ui/react';

// ---------------------------------------------------------------------------
// Network boundary mocks ONLY — aui + coordinator stay REAL.
// ---------------------------------------------------------------------------

let createChatCallCount = 0;
const createdIds: string[] = [];

vi.mock('../../../../lib/api/chats', () => ({
  // A distinct id per call so a duplicate create is visible as a divergence,
  // not just an over-count.
  createChat: vi.fn(async (): Promise<Chat> => {
    createChatCallCount += 1;
    const id = `chat-server-${createChatCallCount}`;
    createdIds.push(id);
    return { id } as Chat;
  }),
  // Benign reads the controller does on load/seed.
  getChat: vi.fn(async (_port: number, chatId: string): Promise<Chat> => ({ id: chatId }) as Chat),
  listChats: vi.fn(async (): Promise<Chat[]> => []),
  getChatWorkflowRuns: vi.fn(async () => []),
  resumeChat: vi.fn(async () => undefined),
  cancelQueuedMessage: vi.fn(async () => undefined),
  editQueuedMessage: vi.fn(async () => undefined),
  trustWorkspace: vi.fn(async () => undefined),
  setChatTuning: vi.fn(async () => undefined),
  setChatConfig: vi.fn(async () => undefined),
  archiveChat: vi.fn(async () => undefined),
}));

vi.mock('../../../../lib/api/attachments', () => ({
  uploadAttachments: vi.fn(async (): Promise<string[]> => []),
}));

// A daemonWs stub (side-band only) plus a facade-client stub that captures
// every `session/prompt` so we can read which sessionId the first prompt
// targets (that equals the controller's daemonId).
const sentPrompts: Array<{ sessionId: string; text: string }> = [];

vi.mock('../../../../lib/daemon/ws-client', () => {
  const daemonWs = {
    setPort: vi.fn(),
    connect: vi.fn(),
    disconnect: vi.fn(),
    get connected() {
      return true;
    },
    send: vi.fn(),
    subscribe: vi.fn(),
    unsubscribe: vi.fn(),
    onEvent: vi.fn(() => () => {}),
    subscribeConnection: vi.fn(() => () => {}),
  };
  return { daemonWs, DaemonWsClient: class {} };
});

vi.mock('../../../../lib/daemon/acp-clients', () => {
  const client = {
    ensureConnected: vi.fn(async () => undefined),
    onSessionUpdate: vi.fn(() => () => {}),
    onPermissionRequest: vi.fn(() => () => {}),
    onGateResolved: vi.fn(() => () => {}),
    onGap: vi.fn(() => () => {}),
    prompt: vi.fn(async (sessionId: string, text: string) => {
      sentPrompts.push({ sessionId, text });
      return {};
    }),
    cancel: vi.fn(),
    resume: vi.fn(async () => ({})),
    respondPermission: vi.fn(),
  };
  return {
    getAcpFacadeClient: vi.fn(() => client),
    resetAcpFacadeClients: vi.fn(),
  };
});

// ---------------------------------------------------------------------------
// Imports AFTER mocks — the subject + the real coordinator/registry/draft.
// ---------------------------------------------------------------------------

import { AssistantRuntimeProvider, useAui } from '@assistant-ui/react';
import { DaemonPortProvider } from '../daemon-port-context';
import { useSessionsThreadList } from '../use-sessions-thread-list';
import { setDraftConfig, clearDraftConfig } from '../draft-config';
import { chatControllerRegistry } from '../chat-controller-registry';
import { createChat, getChat } from '../../../../lib/api/chats';

const PORT = 31415;

type AuiRef = { current: AssistantClient | null };

const AuiCapture: FC<{ auiRef: AuiRef }> = ({ auiRef }) => {
  auiRef.current = useAui();
  return null;
};

// Mounts the SAME runtime tree AppShell composes in production:
// DaemonPortProvider → AssistantRuntimeProvider(useSessionsThreadList()).
const SessionsRuntimeRoot: FC<{ auiRef: AuiRef }> = ({ auiRef }) => {
  const runtime = useSessionsThreadList();
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <AuiCapture auiRef={auiRef} />
    </AssistantRuntimeProvider>
  );
};

function mountRuntime() {
  const auiRef: AuiRef = { current: null };
  const utils = render(
    <DaemonPortProvider port={PORT}>
      <SessionsRuntimeRoot auiRef={auiRef} />
    </DaemonPortProvider>,
  );
  if (!auiRef.current) throw new Error('aui client not captured');
  // Read through the ref, never a snapshot: the client is re-created whenever
  // the runtime's structure changes, and a stale one would act on a dead tree.
  return { aui: () => auiRef.current!, ...utils };
}

/** Drain microtasks + the aui optimistic-update machinery. */
async function flush(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  });
}

/**
 * Mount, switch to a brand-new local thread, stash its draft, then drive BOTH
 * create seams (onNew via append + the native thread-list initialize) in one
 * tick — exactly what production does. Returns the local id + the runtime.
 */
async function newThreadFirstSend(): Promise<{
  aui: () => AssistantClient;
  localId: string;
  unmount: () => void;
}> {
  const { aui, unmount } = mountRuntime();

  await act(async () => {
    await aui().threads.switchToNewThread();
  });
  await flush();

  // The threads scope exposes ids via getState(), not as own properties.
  const localId = aui().threads.getState().mainThreadId;

  setDraftConfig(localId, {
    projectId: 'p1',
    adapterId: 'claude',
    model: 'sonnet',
    permissionMode: 'default',
    planMode: false,
    effort: null,
    fast: false,
    ultracode: false,
    adaptiveThinking: false,
  });

  await act(async () => {
    const sendP = aui().threads.thread('main').append('hello');
    const initP = aui().threads.item('main').initialize();
    await Promise.all([sendP, initP]);
  });
  await flush();

  return { aui, localId, unmount };
}

beforeEach(() => {
  createChatCallCount = 0;
  createdIds.length = 0;
  sentPrompts.length = 0;
  vi.clearAllMocks();
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('new-thread create-once — one POST /api/chats per New+send', () => {
  it('calls createChat EXACTLY ONCE even though both onNew and aui.initialize fire', async () => {
    const { localId, unmount } = await newThreadFirstSend();

    expect(localId).toMatch(/^__LOCALID_/);
    expect(vi.mocked(createChat)).toHaveBeenCalledTimes(1);
    expect(createdIds).toEqual(['chat-server-1']);

    clearDraftConfig(localId);
    unmount();
  });

  it('converges: the controller send target === the stamped item.remoteId (no orphan)', async () => {
    const { aui, localId, unmount } = await newThreadFirstSend();

    // The id aui stamped on the (now-regular) thread item after initialize.
    const stampedRemoteId = aui().threads.item('main').getState().remoteId;
    expect(stampedRemoteId).toBe('chat-server-1');

    // The id the controller actually sent the first message to (== its daemonId).
    const firstSend = sentPrompts[0];
    expect(firstSend).toBeDefined();
    expect(firstSend!.sessionId).toBe(stampedRemoteId);
    expect(firstSend!.sessionId).not.toMatch(/^__LOCALID_/);

    clearDraftConfig(localId);
    unmount();
  });

  it('the registry controller for the local id adopts the SAME daemon id (no id-flip)', async () => {
    const { localId, unmount } = await newThreadFirstSend();

    // The controller is keyed by the STABLE local id (S1) and has adopted its
    // remote id via setRemoteId — hasRemoteId() is now true, threadId unchanged.
    const controller = chatControllerRegistry.getOrCreate(localId, PORT);
    expect(controller.getThreadId()).toBe(localId);
    expect(controller.hasRemoteId()).toBe(true);

    clearDraftConfig(localId);
    unmount();
  });

  it.each([false, true])('loads and sends after offload with a preexisting controller: %s', async (preexisting) => {
    const { aui, localId, unmount } = await newThreadFirstSend();
    const remoteId = 'chat-server-1';
    const original = chatControllerRegistry.get(localId);
    await act(async () => {
      await aui().threads.switchToNewThread();
      aui().threads.item({ id: localId }).detach();
    });
    chatControllerRegistry.dispose(remoteId);
    expect(chatControllerRegistry.get(localId)).toBeUndefined();
    const existing = preexisting ? chatControllerRegistry.getOrCreate(remoteId, PORT) : undefined;
    vi.mocked(getChat).mockClear();
    await act(async () => {
      await aui().threads.switchToThread(localId);
    });
    await flush();

    const reopened = chatControllerRegistry.get(localId);
    expect(reopened).not.toBe(original);
    if (existing) expect(reopened).toBe(existing);
    expect(reopened?.hasRemoteId()).toBe(true);
    expect(reopened?.getDaemonId()).toBe(remoteId);
    expect(getChat).toHaveBeenCalledWith(PORT, remoteId);

    await act(async () => {
      await aui().threads.thread('main').append('follow-up');
    });
    expect(createChat).toHaveBeenCalledTimes(1);
    expect(sentPrompts).toHaveLength(2);
    expect(sentPrompts[1]).toMatchObject({ sessionId: remoteId });
    unmount();
  });
});
