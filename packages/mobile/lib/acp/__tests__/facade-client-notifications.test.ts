import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { resetFakeSockets } from './fake-socket';
import { connected } from './facade-kit';

beforeEach(() => {
  resetFakeSockets();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe('AcpFacadeClient notification fan-out', () => {
  it('routes a session/update to the registered listener', async () => {
    const { client, socket } = await connected();
    const listener = vi.fn();
    client.onSessionUpdate(listener);

    socket.receive({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: 'chat_1',
        update: { sessionUpdate: 'agent_message_chunk', messageId: 'msg_1', content: { type: 'text', text: 'hi' } },
      },
    });

    expect(listener).toHaveBeenCalledWith('chat_1', {
      sessionUpdate: 'agent_message_chunk',
      messageId: 'msg_1',
      content: { type: 'text', text: 'hi' },
    });
  });

  it('routes a permission gate request to the registered listener', async () => {
    const { client, socket } = await connected();
    const listener = vi.fn();
    client.onPermissionRequest(listener);
    const params = {
      sessionId: 'chat_1',
      title: 'Allow Bash to run?',
      subject: { type: 'tool_call', toolCall: { toolCallId: 'toolu_01A', title: 'Bash' } },
      options: [{ optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' }],
    };

    socket.receive({ jsonrpc: '2.0', id: 'gate-req_001', method: 'session/request_permission', params });

    expect(listener).toHaveBeenCalledWith('gate-req_001', params);
  });

  it('denies a malformed gate with an error reply on the wire', async () => {
    const { client, socket } = await connected();
    client.onPermissionRequest(vi.fn());

    socket.receive({
      jsonrpc: '2.0',
      id: 'gate-req_001',
      method: 'session/request_permission',
      params: { sessionId: 'chat_1', title: 'Allow?', options: [] },
    });

    expect(socket.sent[1]).toEqual({
      jsonrpc: '2.0',
      id: 'gate-req_001',
      error: { code: -32602, message: 'invalid params for session/request_permission' },
    });
  });

  it('routes queue_state, gate_resolved, transcript_cleared, and resync to their listeners', async () => {
    const { client, socket } = await connected();
    const queue = vi.fn();
    const resolved = vi.fn();
    const cleared = vi.fn();
    const resync = vi.fn();
    client.onQueueState(queue);
    client.onGateResolved(resolved);
    client.onTranscriptCleared(cleared);
    client.onResync(resync);

    socket.receive({ jsonrpc: '2.0', method: '_mainframe.dev/queue_state', params: { sessionId: 'chat_1', refs: [] } });
    socket.receive({
      jsonrpc: '2.0',
      method: '_mainframe.dev/gate_resolved',
      params: { sessionId: 'chat_1', requestId: 'gate-req_001' },
    });
    socket.receive({ jsonrpc: '2.0', method: '_mainframe.dev/transcript_cleared', params: { sessionId: 'chat_1' } });
    socket.receive({ jsonrpc: '2.0', method: '_mainframe.dev/resync', params: { sessionId: 'chat_1' } });

    expect(queue).toHaveBeenCalledWith('chat_1', []);
    expect(resolved).toHaveBeenCalledWith('chat_1', 'gate-req_001');
    expect(cleared).toHaveBeenCalledWith('chat_1');
    expect(resync).toHaveBeenCalledWith('chat_1');
  });

  it('stops delivering after the listener unsubscribes', async () => {
    const { client, socket } = await connected();
    const listener = vi.fn();
    client.onResync(listener)();

    socket.receive({ jsonrpc: '2.0', method: '_mainframe.dev/resync', params: { sessionId: 'chat_1' } });

    expect(listener).not.toHaveBeenCalled();
  });
});
