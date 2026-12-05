import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import type { JsonRpcNotification, JsonRpcRequest, JsonRpcRequestId } from '@qlan-ro/mainframe-types';
import { AcpNotificationRouter, NOTIFICATION_METHODS } from '../notification-router';

const notification = (method: string, params: unknown): JsonRpcNotification => ({ jsonrpc: '2.0', method, params });
const request = (id: JsonRpcRequest['id'], method: string, params: unknown): JsonRpcRequest => ({
  jsonrpc: '2.0',
  id,
  method,
  params,
});

let onHeartbeat: Mock<(sequence: number) => void>;
let onRequestError: Mock<(id: JsonRpcRequestId, code: number, message: string) => void>;
let router: AcpNotificationRouter;

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  onHeartbeat = vi.fn();
  onRequestError = vi.fn();
  router = new AcpNotificationRouter(onHeartbeat, onRequestError);
});

afterEach(() => vi.restoreAllMocks());

describe('NOTIFICATION_METHODS', () => {
  it('lists the nine routed notification methods in table order', () => {
    expect(NOTIFICATION_METHODS).toEqual([
      'session/update',
      '_mainframe.dev/heartbeat',
      '_mainframe.dev/queue_state',
      '_mainframe.dev/transcript_cleared',
      '_mainframe.dev/compaction',
      '_mainframe.dev/gate_resolved',
      '_mainframe.dev/resync',
      '_mainframe.dev/replay_complete',
      '_mainframe.dev/cursor',
    ]);
  });
});

describe('AcpNotificationRouter cursor', () => {
  it('delivers _mainframe.dev/cursor as (sessionId, {epoch, revision})', () => {
    const listener = vi.fn();
    router.onCursor(listener);
    router.handleNotification(notification('_mainframe.dev/cursor', { sessionId: 'chat_1', epoch: 'e1', revision: 4 }));
    expect(listener).toHaveBeenCalledWith('chat_1', { epoch: 'e1', revision: 4 });
  });

  it('drops a malformed cursor', () => {
    const listener = vi.fn();
    router.onCursor(listener);
    router.handleNotification(notification('_mainframe.dev/cursor', { sessionId: 'chat_1', epoch: 'e1' }));
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('AcpNotificationRouter fan-out', () => {
  it('delivers a session/update as (sessionId, update)', () => {
    const listener = vi.fn();
    router.onSessionUpdate(listener);

    router.handleNotification(
      notification('session/update', {
        sessionId: 'chat_1',
        update: {
          sessionUpdate: 'agent_message',
          messageId: 'msg_1',
          content: [{ type: 'text', text: 'hi' }],
          _meta: { '_mainframe.dev': { containerId: 'dmsg_1' } },
        },
      }),
    );

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith('chat_1', {
      sessionUpdate: 'agent_message',
      messageId: 'msg_1',
      content: [{ type: 'text', text: 'hi' }],
      _meta: { '_mainframe.dev': { containerId: 'dmsg_1' } },
    });
  });

  it('delivers the heartbeat sequence to the constructor listener', () => {
    router.handleNotification(notification('_mainframe.dev/heartbeat', { sequence: 42 }));

    expect(onHeartbeat).toHaveBeenCalledWith(42);
  });

  it('delivers a queue_state as (sessionId, refs)', () => {
    const listener = vi.fn();
    router.onQueueState(listener);
    const ref = {
      messageId: 'dmsg_0003',
      chatId: 'chat_1',
      uuid: 'a1b2c3d4',
      content: 'Continue with the fix',
      timestamp: '2026-07-08T10:15:30.000Z',
    };

    router.handleNotification(notification('_mainframe.dev/queue_state', { sessionId: 'chat_1', refs: [ref] }));

    expect(listener).toHaveBeenCalledWith('chat_1', [ref]);
  });

  it('delivers an empty queue_state snapshot', () => {
    const listener = vi.fn();
    router.onQueueState(listener);

    router.handleNotification(notification('_mainframe.dev/queue_state', { sessionId: 'chat_1', refs: [] }));

    expect(listener).toHaveBeenCalledWith('chat_1', []);
  });

  it('delivers transcript_cleared as (sessionId)', () => {
    const listener = vi.fn();
    router.onTranscriptCleared(listener);

    router.handleNotification(notification('_mainframe.dev/transcript_cleared', { sessionId: 'chat_1' }));

    expect(listener).toHaveBeenCalledWith('chat_1');
  });

  it('delivers resync as (sessionId)', () => {
    const listener = vi.fn();
    router.onResync(listener);

    router.handleNotification(notification('_mainframe.dev/resync', { sessionId: 'chat_1' }));

    expect(listener).toHaveBeenCalledWith('chat_1');
  });

  it('delivers compaction as (sessionId, phase)', () => {
    const listener = vi.fn();
    router.onCompaction(listener);

    router.handleNotification(notification('_mainframe.dev/compaction', { sessionId: 'chat_1', phase: 'started' }));

    expect(listener).toHaveBeenCalledWith('chat_1', 'started');
  });

  it('delivers gate_resolved as (sessionId, requestId)', () => {
    const listener = vi.fn();
    router.onGateResolved(listener);

    router.handleNotification(
      notification('_mainframe.dev/gate_resolved', { sessionId: 'chat_1', requestId: 'gate-req_001' }),
    );

    expect(listener).toHaveBeenCalledWith('chat_1', 'gate-req_001');
  });

  it('fans one notification out to every registered listener', () => {
    const first = vi.fn();
    const second = vi.fn();
    router.onResync(first);
    router.onResync(second);

    router.handleNotification(notification('_mainframe.dev/resync', { sessionId: 'chat_1' }));

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('stops delivering after the returned unsubscribe runs', () => {
    const listener = vi.fn();
    const unsubscribe = router.onResync(listener);

    unsubscribe();
    router.handleNotification(notification('_mainframe.dev/resync', { sessionId: 'chat_1' }));

    expect(listener).not.toHaveBeenCalled();
  });

  it('ignores an unknown method', () => {
    const listener = vi.fn();
    router.onSessionUpdate(listener);

    router.handleNotification(notification('_mainframe.dev/telepathy', { sessionId: 'chat_1' }));

    expect(listener).not.toHaveBeenCalled();
  });

  it('drops a notification whose params fail the schema', () => {
    const listener = vi.fn();
    router.onQueueState(listener);

    router.handleNotification(
      notification('_mainframe.dev/queue_state', { sessionId: 'chat_1', refs: 'not-an-array' }),
    );

    expect(listener).not.toHaveBeenCalled();
  });

  it('drops a session/update whose update variant is unknown', () => {
    const listener = vi.fn();
    router.onSessionUpdate(listener);

    router.handleNotification(
      notification('session/update', { sessionId: 'chat_1', update: { sessionUpdate: 'telepathy_chunk' } }),
    );

    expect(listener).not.toHaveBeenCalled();
  });
});

describe('AcpNotificationRouter permission requests', () => {
  const gateParams = {
    sessionId: 'chat_1',
    title: 'Allow Bash to run?',
    subject: { type: 'tool_call', toolCall: { toolCallId: 'toolu_01A', title: 'Bash' } },
    options: [{ optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' }],
    _meta: { '_mainframe.dev': { controlRequest: { requestId: 'req_001', toolUseId: 'toolu_01A', toolName: 'Bash' } } },
  };

  it('delivers the gate as (rpcId, request)', () => {
    const listener = vi.fn();
    router.onPermissionRequest(listener);

    router.handleRequest(request('gate-req_001', 'session/request_permission', gateParams));

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith('gate-req_001', gateParams);
  });

  it('replies -32602 and delivers nothing when the gate params are malformed', () => {
    const listener = vi.fn();
    router.onPermissionRequest(listener);

    router.handleRequest(request('gate-req_002', 'session/request_permission', { ...gateParams, options: [] }));

    expect(listener).not.toHaveBeenCalled();
    expect(onRequestError).toHaveBeenCalledWith(
      'gate-req_002',
      -32602,
      'invalid params for session/request_permission',
    );
  });

  it('ignores a request under another method', () => {
    const listener = vi.fn();
    router.onPermissionRequest(listener);

    router.handleRequest(request(7, 'fs/read_text_file', { path: '/etc/passwd' }));

    expect(listener).not.toHaveBeenCalled();
    expect(onRequestError).not.toHaveBeenCalled();
  });

  it('ignores a gate request carrying a null id, since there is nothing to answer under', () => {
    const listener = vi.fn();
    router.onPermissionRequest(listener);

    router.handleRequest(request(null, 'session/request_permission', gateParams));

    expect(listener).not.toHaveBeenCalled();
    expect(onRequestError).not.toHaveBeenCalled();
  });
});
