/**
 * AcpNotificationRouter — behavior tests (todo #350 plan review fixes, T30, R3.7).
 */
import { describe, expect, it, vi, type Mock } from 'vitest';
import { strToU8, zlibSync } from 'fflate';
import type { JsonRpcNotification, JsonRpcRequest } from '@qlan-ro/mainframe-types';
import { AcpNotificationRouter, NOTIFICATION_METHODS, type NotificationMethod } from '../acp-notification-router';

function makeRouter() {
  const onHeartbeat = vi.fn();
  const onRequestError = vi.fn();
  const router = new AcpNotificationRouter(onHeartbeat, onRequestError);
  return { router, onHeartbeat, onRequestError };
}

describe('AcpNotificationRouter.handleRequest — session/request_permission', () => {
  it('a malformed permission request is answered with an error, not silently dropped', () => {
    const { router, onRequestError } = makeRouter();
    const listener = vi.fn();
    router.onPermissionRequest(listener);

    const request: JsonRpcRequest = {
      jsonrpc: '2.0',
      id: 'gate-1',
      method: 'session/request_permission',
      params: 'not-an-object',
    } as unknown as JsonRpcRequest;
    router.handleRequest(request);

    expect(onRequestError).toHaveBeenCalledWith('gate-1', -32602, expect.any(String));
    expect(listener).not.toHaveBeenCalled();
  });

  it('a valid permission request dispatches to listeners without an error reply', () => {
    const { router, onRequestError } = makeRouter();
    const listener = vi.fn();
    router.onPermissionRequest(listener);

    const request: JsonRpcRequest = {
      jsonrpc: '2.0',
      id: 'gate-2',
      method: 'session/request_permission',
      params: {
        sessionId: 'chat_1',
        title: 'Run a command',
        options: [{ optionId: 'allow-once', name: 'Allow', kind: 'allow_once' }],
      },
    } as unknown as JsonRpcRequest;
    router.handleRequest(request);

    expect(onRequestError).not.toHaveBeenCalled();
    expect(listener).toHaveBeenCalledWith('gate-2', expect.objectContaining({ sessionId: 'chat_1' }));
  });

  it('ignores a request for an unrelated method', () => {
    const { router, onRequestError } = makeRouter();
    const listener = vi.fn();
    router.onPermissionRequest(listener);

    router.handleRequest({
      jsonrpc: '2.0',
      id: 'x',
      method: 'session/cancel',
      params: {},
    } as unknown as JsonRpcRequest);

    expect(onRequestError).not.toHaveBeenCalled();
    expect(listener).not.toHaveBeenCalled();
  });
});

const UPDATE = { sessionUpdate: 'agent_message_chunk', messageId: 'msg_1', content: { type: 'text', text: 'hi' } };
const QUEUED_REF = {
  messageId: 'msg_q1',
  chatId: 'chat_1',
  uuid: 'uuid-1',
  content: 'queued prompt',
  timestamp: '2026-09-15T00:00:00.000Z',
};

/** One wire frame per routed method, with the listener arguments the table projects out of it. */
const CASES: Record<NotificationMethod, { params: unknown; args: unknown[] }> = {
  'session/update': { params: { sessionId: 'chat_1', update: UPDATE }, args: ['chat_1', UPDATE] },
  '_mainframe.dev/heartbeat': { params: { sequence: 7 }, args: [7] },
  '_mainframe.dev/queue_state': {
    params: { sessionId: 'chat_1', refs: [QUEUED_REF] },
    args: ['chat_1', [QUEUED_REF]],
  },
  '_mainframe.dev/transcript_cleared': { params: { sessionId: 'chat_1' }, args: ['chat_1'] },
  '_mainframe.dev/compaction': { params: { sessionId: 'chat_1', phase: 'started' }, args: ['chat_1', 'started'] },
  '_mainframe.dev/retry_status': {
    params: { sessionId: 'chat_1', attempt: 2, maxAttempts: 5, reason: 'Reconnecting... 2/5' },
    args: ['chat_1', { attempt: 2, maxAttempts: 5 }],
  },
  '_mainframe.dev/gate_resolved': {
    params: { sessionId: 'chat_1', requestId: 'gate-req_001' },
    args: ['chat_1', 'gate-req_001'],
  },
  '_mainframe.dev/resync': { params: { sessionId: 'chat_1' }, args: ['chat_1'] },
  '_mainframe.dev/replay_complete': { params: { sessionId: 'chat_1' }, args: ['chat_1', false] },
  '_mainframe.dev/cursor': {
    params: { sessionId: 'chat_1', epoch: 'epoch-1', revision: 4 },
    args: ['chat_1', { epoch: 'epoch-1', revision: 4 }],
  },
  '_mainframe.dev/turn_update': {
    params: { sessionId: 'chat_1', turnId: 'turn:c1', state: { phase: 'ended', end: 'finished', needsYou: false } },
    args: ['chat_1', { turnId: 'turn:c1', state: { phase: 'ended', end: 'finished', needsYou: false } }],
  },
};

/** `_mainframe.dev/heartbeat` has no public registrar — its listener is the constructor callback. */
const SUBSCRIBE: Record<
  Exclude<NotificationMethod, '_mainframe.dev/heartbeat'>,
  (router: AcpNotificationRouter, listener: () => void) => void
> = {
  'session/update': (router, listener) => router.onSessionUpdate(listener),
  '_mainframe.dev/queue_state': (router, listener) => router.onQueueState(listener),
  '_mainframe.dev/transcript_cleared': (router, listener) => router.onTranscriptCleared(listener),
  '_mainframe.dev/compaction': (router, listener) => router.onCompaction(listener),
  '_mainframe.dev/retry_status': (router, listener) => router.onRetryStatus(listener),
  '_mainframe.dev/gate_resolved': (router, listener) => router.onGateResolved(listener),
  '_mainframe.dev/resync': (router, listener) => router.onResync(listener),
  '_mainframe.dev/replay_complete': (router, listener) => router.onReplayComplete(listener),
  '_mainframe.dev/cursor': (router, listener) => router.onCursor(listener),
  '_mainframe.dev/turn_update': (router, listener) => router.onTurnRow(listener),
};

function subscribeAll(): { router: AcpNotificationRouter; listeners: Record<NotificationMethod, Mock> } {
  const { router, onHeartbeat } = makeRouter();
  const listeners = { '_mainframe.dev/heartbeat': onHeartbeat } as Record<NotificationMethod, Mock>;
  for (const [method, subscribe] of Object.entries(SUBSCRIBE)) {
    const listener = vi.fn();
    subscribe(router, listener);
    listeners[method as NotificationMethod] = listener;
  }
  return { router, listeners };
}

describe('AcpNotificationRouter.handleNotification — table routing', () => {
  it('every routed method has a case, and every case is routed', () => {
    expect([...NOTIFICATION_METHODS].sort()).toEqual(Object.keys(CASES).sort());
  });

  it.each([...NOTIFICATION_METHODS])('%s reaches only its own listener, with the projected params', (method) => {
    const { router, listeners } = subscribeAll();

    router.handleNotification({ jsonrpc: '2.0', method, params: CASES[method].params } as JsonRpcNotification);

    expect(listeners[method]).toHaveBeenCalledTimes(1);
    expect(listeners[method]).toHaveBeenCalledWith(...CASES[method].args);
    for (const other of NOTIFICATION_METHODS) {
      if (other !== method) expect(listeners[other]).not.toHaveBeenCalled();
    }
  });

  it('ignores an unknown method without warning or dispatch', () => {
    const { router, listeners } = subscribeAll();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    router.handleNotification({ jsonrpc: '2.0', method: '_mainframe.dev/unknown', params: {} } as JsonRpcNotification);

    expect(warn).not.toHaveBeenCalled();
    for (const method of NOTIFICATION_METHODS) expect(listeners[method]).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('a malformed notification is dropped with a warning naming the method and the failing path, not the payload', () => {
    const { router, listeners } = subscribeAll();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    router.handleNotification({
      jsonrpc: '2.0',
      method: '_mainframe.dev/compaction',
      params: { sessionId: 'chat_1', phase: 'not-a-phase' },
    } as JsonRpcNotification);

    expect(warn).toHaveBeenCalledWith('[acp-client] dropped malformed compaction at phase');
    expect(listeners['_mainframe.dev/compaction']).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('_mainframe.dev/retry_status passes only the attempt when the wire carries no maximum', () => {
    const { router } = makeRouter();
    const listener = vi.fn();
    router.onRetryStatus(listener);

    router.handleNotification({
      jsonrpc: '2.0',
      method: '_mainframe.dev/retry_status',
      params: { sessionId: 'chat_1', attempt: 0 },
    } as JsonRpcNotification);

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0]).toEqual(['chat_1', { attempt: 0 }]);
    expect(Object.keys(listener.mock.calls[0]![1])).toEqual(['attempt']);
  });

  it('_mainframe.dev/replay_complete normalizes a present aborted:true', () => {
    const { router } = makeRouter();
    const listener = vi.fn();
    router.onReplayComplete(listener);

    router.handleNotification({
      jsonrpc: '2.0',
      method: '_mainframe.dev/replay_complete',
      params: { sessionId: 'chat_1', aborted: true },
    } as JsonRpcNotification);

    expect(listener).toHaveBeenCalledWith('chat_1', true);
  });

  it('an unsubscribed listener stops receiving its method', () => {
    const { router } = makeRouter();
    const listener = vi.fn();
    const unsubscribe = router.onResync(listener);

    unsubscribe();
    router.handleNotification({
      jsonrpc: '2.0',
      method: '_mainframe.dev/resync',
      params: { sessionId: 'chat_1' },
    } as JsonRpcNotification);

    expect(listener).not.toHaveBeenCalled();
  });
});

describe('AcpNotificationRouter — _mainframe.dev/turn_rows (todo #467)', () => {
  const RUNNING = { phase: 'running', needsYou: false } as const;
  const item = (id: string) => ({
    sessionUpdate: 'agent_message',
    messageId: id,
    content: [{ type: 'text', text: id }],
    _meta: { '_mainframe.dev': { itemCreated: true } },
  });
  const rows = [
    { turnId: 'turn:a', origin: 'prompt', items: [item('a1'), item('a2')], state: RUNNING, itemsBefore: 3 },
    { turnId: 'turn:a', origin: 'prompt', items: [item('a3')], state: RUNNING, continued: true },
  ];

  function routed(params: unknown) {
    const { router } = makeRouter();
    const calls: unknown[] = [];
    router.onSessionUpdate((sessionId, update) => calls.push([sessionId, 'messageId' in update && update.messageId]));
    router.onTurnRow((sessionId, info) => calls.push([sessionId, info]));
    router.handleNotification({ jsonrpc: '2.0', method: '_mainframe.dev/turn_rows', params } as JsonRpcNotification);
    return calls;
  }

  const expected = [
    ['chat_1', { turnId: 'turn:a', origin: 'prompt', state: RUNNING, itemsBefore: 3 }],
    ['chat_1', 'a1'],
    ['chat_1', 'a2'],
    ['chat_1', { turnId: 'turn:a', origin: 'prompt', state: RUNNING, continued: true }],
    ['chat_1', 'a3'],
  ];

  it('hands each row its info, then its items in order, a continued piece after the row it continues', () => {
    expect(routed({ sessionId: 'chat_1', replace: true, rows })).toEqual(expected);
  });

  it('reads compressed batches of rows the same way', () => {
    const data = btoa(String.fromCharCode(...zlibSync(strToU8(JSON.stringify(rows)))));
    const batch = { sessionId: 'chat_1', encoding: 'deflate+base64', count: 2, data };
    expect(routed({ sessionId: 'chat_1', replace: false, batches: [batch] })).toEqual(expected);
  });

  it('drops a batch for another session whole', () => {
    const data = btoa(String.fromCharCode(...zlibSync(strToU8(JSON.stringify(rows)))));
    const batch = { sessionId: 'chat_2', encoding: 'deflate+base64', count: 2, data };
    expect(routed({ sessionId: 'chat_1', replace: true, batches: [batch] })).toEqual([]);
  });

  describe('a message that cannot be read', () => {
    const SECRET = 'tool-output-secret';
    const secretRows = [{ ...rows[0], items: [{ ...item('a1'), content: [{ type: 'text', text: SECRET }] }] }];
    const deflate = (value: unknown) => btoa(String.fromCharCode(...zlibSync(strToU8(JSON.stringify(value)))));

    function rejected(params: unknown) {
      const { router } = makeRouter();
      const sessions: Array<string | undefined> = [];
      const updates = vi.fn();
      router.onSnapshotRejected((sessionId) => sessions.push(sessionId));
      router.onSessionUpdate(updates);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      router.handleNotification({ jsonrpc: '2.0', method: '_mainframe.dev/turn_rows', params } as JsonRpcNotification);
      const logged = JSON.stringify(warn.mock.calls);
      warn.mockRestore();
      return { sessions, updates, logged };
    }

    it('reports an undecodable batch for its session and applies none of it', () => {
      const batch = { sessionId: 'chat_1', encoding: 'deflate+base64', count: 1, data: btoa('not zlib') };
      const { sessions, updates } = rejected({ sessionId: 'chat_1', replace: false, batches: [batch] });
      expect(sessions).toEqual(['chat_1']);
      expect(updates).not.toHaveBeenCalled();
    });

    it('reports a batch holding a malformed row, logging its index and paths but none of its content', () => {
      const bad = [{ ...secretRows[0], state: { phase: SECRET } }];
      const batch = { sessionId: 'chat_1', encoding: 'deflate+base64', count: 1, data: deflate(bad) };
      const { sessions, updates, logged } = rejected({ sessionId: 'chat_1', replace: false, batches: [batch] });
      expect(sessions).toEqual(['chat_1']);
      expect(updates).not.toHaveBeenCalled();
      expect(logged).toContain('turn row 0 at state.phase');
      expect(logged).not.toContain(SECRET);
    });

    it('reports a batch whose valid rows match its count beside one malformed extra entry', () => {
      const batch = {
        sessionId: 'chat_1',
        encoding: 'deflate+base64',
        count: 2,
        data: deflate([...rows, { turnId: SECRET }]),
      };
      const { sessions, updates, logged } = rejected({ sessionId: 'chat_1', replace: false, batches: [batch] });
      expect(sessions).toEqual(['chat_1']);
      expect(updates).not.toHaveBeenCalled();
      expect(logged).toContain('3 entries, expected 2');
      expect(logged).not.toContain(SECRET);
    });

    it('reports a malformed plain message for the session it names, logging only the paths', () => {
      const bad = [{ ...secretRows[0], origin: SECRET }];
      const { sessions, logged } = rejected({ sessionId: 'chat_1', replace: false, rows: bad });
      expect(sessions).toEqual(['chat_1']);
      expect(logged).toContain('rows.0.origin');
      expect(logged).not.toContain(SECRET);
    });

    it('reports a message that names no session to every session', () => {
      expect(rejected({ replace: false, rows: secretRows }).sessions).toEqual([undefined]);
    });
  });
});
