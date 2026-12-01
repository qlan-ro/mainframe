/**
 * Behavior tests for ChatWsSubscription (desktop-cutover pass).
 *
 * The module shrank from a full reconnect/ack orchestrator (subscribe:ack
 * gating with a 2s fallback timer, restorePendingPermission,
 * getRecentlyReplied/hasUnreconciledPendings) to the side-band attachment
 * only: subscribe + warm immediately, swallow the chat's own subscribe:ack,
 * forward every other event, and re-subscribe+warm on reconnect. The
 * retired mechanisms' behaviors (permission redelivery, reconcile-on-reseed)
 * are covered where they now live: AcpSessionPlane (resume redelivery) and
 * AcpChatController's reconcile suite (dispatchFromPlane).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { DaemonEvent } from '@qlan-ro/mainframe-types';
import type { DaemonWsClient } from '../../../../lib/daemon/ws-client';

vi.mock('../../../../lib/api/chats', () => ({
  resumeChat: vi.fn().mockResolvedValue(undefined),
}));

import { resumeChat } from '../../../../lib/api/chats';
import { ChatWsSubscription, type ChatWsHost } from '../chat-ws-subscription';

interface FakeWs {
  fakeClient: DaemonWsClient;
  pushEvent: (event: DaemonEvent) => void;
  fireConnectionListener: () => void;
  fireDisconnect: () => void;
  subscribeCalls: string[];
  snapshotCalls: string[];
  unsubscribeCalls: string[];
}

function makeFakeWs(initiallyConnected = true): FakeWs {
  let eventHandler: ((event: DaemonEvent) => void) | null = null;
  let connListener: (() => void) | null = null;
  let isConnected = initiallyConnected;
  const subscribeCalls: string[] = [];
  const unsubscribeCalls: string[] = [];
  const snapshotCalls: string[] = [];

  const fakeClient: DaemonWsClient = {
    get connected() {
      return isConnected;
    },
    send: () => {},
    onEvent(handler: (event: DaemonEvent) => void) {
      eventHandler = handler;
      return () => {
        eventHandler = null;
      };
    },
    subscribe(chatId: string, snapshotOnly?: boolean) {
      if (snapshotOnly) snapshotCalls.push(chatId);
      else subscribeCalls.push(chatId);
    },
    unsubscribe(chatId: string) {
      unsubscribeCalls.push(chatId);
    },
    subscribeConnection(listener: () => void) {
      connListener = listener;
      return () => {
        connListener = null;
      };
    },
    setPort: () => {},
    connect: () => {},
    disconnect: () => {},
  } as unknown as DaemonWsClient;

  return {
    fakeClient,
    subscribeCalls,
    snapshotCalls,
    unsubscribeCalls,
    pushEvent(event) {
      // No-op once torn down (post-detach) — matches a real WS client, which
      // simply has no listener left to call.
      eventHandler?.(event);
    },
    fireConnectionListener() {
      isConnected = true;
      if (!connListener) throw new Error('connection listener not registered — call attach() first');
      connListener();
    },
    fireDisconnect() {
      isConnected = false;
      if (!connListener) throw new Error('connection listener not registered — call attach() first');
      connListener();
    },
  };
}

const CHAT_ID = 'chat-ws-sub';
const PORT = 9999;

function makeHost(ws: FakeWs, overrides: Partial<ChatWsHost> = {}): ChatWsHost & { events: DaemonEvent[] } {
  const events: DaemonEvent[] = [];
  return {
    chatId: CHAT_ID,
    port: PORT,
    ws: ws.fakeClient,
    onEvent: (e) => events.push(e),
    isDisposed: () => false,
    events,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('ChatWsSubscription.attach — subscribes and warms immediately', () => {
  it('calls ws.subscribe(chatId) and resumeChat(port, chatId) with no ack wait', () => {
    const ws = makeFakeWs();
    const sub = new ChatWsSubscription(makeHost(ws));

    sub.attach();

    expect(ws.subscribeCalls).toEqual([CHAT_ID]);
    expect(resumeChat).toHaveBeenCalledWith(PORT, CHAT_ID, { waitFor: 'transcript', initialWindow: true });
  });

  it('is idempotent — a second attach() does not re-subscribe', () => {
    const ws = makeFakeWs();
    const sub = new ChatWsSubscription(makeHost(ws));

    sub.attach();
    sub.attach();

    expect(ws.subscribeCalls).toEqual([CHAT_ID]);
  });
});

describe('ChatWsSubscription — event routing', () => {
  it('swallows this chat’s own subscribe:ack', () => {
    const ws = makeFakeWs();
    const host = makeHost(ws);
    new ChatWsSubscription(host).attach();

    ws.pushEvent({ type: 'subscribe:ack', chatId: CHAT_ID });

    expect(host.events).toEqual([]);
  });

  it('forwards a subscribe:ack for a different chat', () => {
    const ws = makeFakeWs();
    const host = makeHost(ws);
    new ChatWsSubscription(host).attach();

    ws.pushEvent({ type: 'subscribe:ack', chatId: 'other-chat' });

    expect(host.events).toEqual([{ type: 'subscribe:ack', chatId: 'other-chat' }]);
  });

  it('forwards every other event to the host', () => {
    const ws = makeFakeWs();
    const host = makeHost(ws);
    new ChatWsSubscription(host).attach();

    ws.pushEvent({ type: 'chat.trustRequired', chatId: CHAT_ID, projectPath: '/p' });

    expect(host.events).toEqual([{ type: 'chat.trustRequired', chatId: CHAT_ID, projectPath: '/p' }]);
  });

  it('drops events once the host reports disposed', () => {
    const ws = makeFakeWs();
    let disposed = false;
    const host = makeHost(ws, { isDisposed: () => disposed });
    new ChatWsSubscription(host).attach();

    disposed = true;
    ws.pushEvent({ type: 'chat.trustRequired', chatId: CHAT_ID, projectPath: '/p' });

    expect(host.events).toEqual([]);
  });
});

describe('ChatWsSubscription — reconnect', () => {
  it('re-subscribes and re-warms when the socket opens again after a drop', () => {
    const ws = makeFakeWs();
    const sub = new ChatWsSubscription(makeHost(ws));
    sub.attach();
    vi.mocked(resumeChat).mockClear();
    ws.subscribeCalls.length = 0;

    ws.fireDisconnect();
    expect(ws.subscribeCalls).toEqual([]);
    ws.fireConnectionListener();

    expect(ws.subscribeCalls).toEqual([CHAT_ID]);
    expect(resumeChat).toHaveBeenCalledWith(PORT, CHAT_ID, { waitFor: 'transcript', initialWindow: true });
  });

  it('does nothing on the first open of a socket it subscribed before', async () => {
    const ws = makeFakeWs(false);
    const sub = new ChatWsSubscription(makeHost(ws));
    sub.attach();
    await sub.whenTranscriptReady();
    vi.mocked(resumeChat).mockClear();
    ws.subscribeCalls.length = 0;

    ws.fireConnectionListener();

    expect(ws.subscribeCalls).toEqual([]);
    expect(resumeChat).not.toHaveBeenCalled();
  });

  it('asks again on that first open if the warm-up request failed', async () => {
    vi.mocked(resumeChat).mockRejectedValueOnce(new Error('daemon not up yet'));
    const ws = makeFakeWs(false);
    const sub = new ChatWsSubscription(makeHost(ws));
    sub.attach();
    await sub.whenTranscriptReady();
    vi.mocked(resumeChat).mockClear();
    ws.subscribeCalls.length = 0;

    ws.fireConnectionListener();

    expect(ws.subscribeCalls).toEqual([CHAT_ID]);
    expect(resumeChat).toHaveBeenCalledTimes(1);
  });
});

describe('ChatWsSubscription — warm-up failure on an open socket', () => {
  it('retries once, and stops after that', async () => {
    vi.mocked(resumeChat).mockReset().mockRejectedValue(new Error('daemon busy'));
    const ws = makeFakeWs(true);
    const sub = new ChatWsSubscription(makeHost(ws));
    sub.attach();
    await sub.whenTranscriptReady();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(resumeChat).toHaveBeenCalledTimes(2);
    vi.mocked(resumeChat).mockReset().mockResolvedValue(undefined);
  });
});

describe('ChatWsSubscription.detach', () => {
  it('unsubscribes and stops forwarding further events', () => {
    const ws = makeFakeWs();
    const host = makeHost(ws);
    const sub = new ChatWsSubscription(host);
    sub.attach();

    sub.detach();

    expect(ws.unsubscribeCalls).toEqual([CHAT_ID]);
    ws.pushEvent({ type: 'chat.trustRequired', chatId: CHAT_ID, projectPath: '/p' });
    expect(host.events).toEqual([]);
  });
});

it('takes snapshots while idle, switches to a viewer while active, and resumes observation on reconnect', () => {
  const ws = makeFakeWs();
  const host = makeHost(ws);
  const subscription = new ChatWsSubscription(host);
  subscription.attach(false);

  expect(ws.snapshotCalls).toEqual([CHAT_ID]);
  expect(ws.subscribeCalls).toEqual([]);
  expect(resumeChat).not.toHaveBeenCalled();
  const snapshot: DaemonEvent = { type: 'worktree.offer.snapshot', chatId: CHAT_ID, offers: [] };
  ws.pushEvent(snapshot);
  ws.pushEvent({ type: 'error', error: 'unrelated' });
  expect(host.events).toEqual([snapshot]);

  subscription.setTranscriptWarmup(true);
  expect(ws.subscribeCalls).toEqual([CHAT_ID]);
  expect(resumeChat).toHaveBeenCalledTimes(1);

  subscription.setTranscriptWarmup(false);
  ws.fireDisconnect();
  ws.fireConnectionListener();
  subscription.detach();
  expect(ws.unsubscribeCalls).toEqual([CHAT_ID]);
  expect(ws.snapshotCalls).toEqual([CHAT_ID, CHAT_ID]);
  expect(resumeChat).toHaveBeenCalledTimes(1);
});
