import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { flush, initializeResult, resetFakeSockets } from './fake-socket';
import { completeHandshake, connected, harness } from './facade-kit';

beforeEach(() => {
  resetFakeSockets();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe('AcpFacadeClient handshake', () => {
  it('dials the freshly resolved url and sends initialize pinned to protocol version 2', async () => {
    const { socket, url } = await connected();

    expect(url()).toBe('ws://test/acp/claude?token=tok');
    expect(socket.sent[0]).toEqual({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: 2,
        info: { name: 'mainframe-mobile', version: '0.1.0' },
        _meta: {
          '_mainframe.dev': {
            revisionCursors: true,
            compressedReplay: true,
            replayResultPreviews: true,
            windowedHistory: true,
            lazyToolImages: true,
          },
        },
      },
    });
  });

  it('sends the caller-supplied client info', async () => {
    const { socket } = await connected({ clientInfo: { name: 'test-harness', version: '9.9.9' } });

    expect((socket.sent[0] as { params: { info: unknown } }).params.info).toEqual({
      name: 'test-harness',
      version: '9.9.9',
    });
  });

  it('exposes the daemon _mainframe.dev capabilities after the handshake', async () => {
    const { client } = await connected();

    expect(client.connected).toBe(true);
    expect(client.mainframeCapabilities).toEqual({
      richPermissionAnswers: true,
      queuedPrompts: true,
      retryMarkers: true,
      heartbeatIntervalMs: 15_000,
    });
  });

  it('reports no capabilities when the daemon advertises none', async () => {
    const h = harness();
    const pending = h.client.ensureConnected();
    await flush();
    await completeHandshake(h.sockets[0]!, initializeResult({ _meta: undefined }));
    await pending;

    expect(h.client.mainframeCapabilities).toBeNull();
  });

  it('refuses a daemon that negotiates another protocol version', async () => {
    const h = harness();
    const pending = h.client.ensureConnected();
    await flush();
    h.sockets[0]!.open();
    await flush();
    h.sockets[0]!.receive({ jsonrpc: '2.0', id: 1, result: initializeResult({ protocolVersion: 3 }) });

    await expect(pending).rejects.toThrow('[acp] daemon negotiated an unsupported protocol version 3');
    expect(h.client.connected).toBe(false);
    expect(h.sockets[0]!.closed).toBe(true);
  });

  it('shares one handshake between concurrent callers', async () => {
    const h = harness();
    const first = h.client.ensureConnected();
    const second = h.client.ensureConnected();
    await flush();
    await completeHandshake(h.sockets[0]!);

    await Promise.all([first, second]);

    expect(h.sockets).toHaveLength(1);
  });

  it('resolves at once for an already connected client', async () => {
    const { client, sockets } = await connected();

    await client.ensureConnected();

    expect(sockets).toHaveLength(1);
  });

  it('forgets a failed handshake so the next call redials', async () => {
    const h = harness();
    const pending = h.client.ensureConnected();
    await flush();
    h.sockets[0]!.fail('Expected HTTP 101 response but was 500');
    await expect(pending).rejects.toThrow();

    const retry = h.client.ensureConnected();
    await flush();
    await completeHandshake(h.sockets[1]!);
    await retry;

    expect(h.sockets).toHaveLength(2);
    expect(h.client.connected).toBe(true);
  });
});

describe('AcpFacadeClient session requests', () => {
  it('sends a prompt as one text block and returns the daemon queue position', async () => {
    const { client, socket } = await connected();

    const pending = client.prompt('chat_1', 'Run the tests');
    await flush();
    expect(socket.sent[1]).toEqual({
      jsonrpc: '2.0',
      id: 2,
      method: 'session/prompt',
      params: { sessionId: 'chat_1', prompt: [{ type: 'text', text: 'Run the tests' }] },
    });

    socket.receive({ jsonrpc: '2.0', id: 2, result: { _meta: { '_mainframe.dev': { position: 2 } } } });

    await expect(pending).resolves.toEqual({ _meta: { '_mainframe.dev': { position: 2 } } });
  });

  it('carries the prompt send meta through untouched', async () => {
    const { client, socket } = await connected();

    void client.prompt('chat_1', '/review HEAD~1', {
      _meta: { '_mainframe.dev': { attachmentIds: ['att_01HZY3A'], command: { name: 'review', source: 'project' } } },
    });
    await flush();

    expect((socket.sent[1] as { params: unknown }).params).toEqual({
      sessionId: 'chat_1',
      prompt: [{ type: 'text', text: '/review HEAD~1' }],
      _meta: { '_mainframe.dev': { attachmentIds: ['att_01HZY3A'], command: { name: 'review', source: 'project' } } },
    });
  });

  it('sends session/cancel as a notification', async () => {
    const { client, socket } = await connected();

    client.cancel('chat_1');

    expect(socket.sent[1]).toEqual({
      jsonrpc: '2.0',
      method: 'session/cancel',
      params: { sessionId: 'chat_1' },
    });
  });

  it('sends session/resume with the replay cursor and returns the replay summary', async () => {
    const { client, socket } = await connected();

    const pending = client.resume('chat_1', '/repo', { type: 'item', itemId: 'msg_agent_01' });
    await flush();
    expect(socket.sent[1]).toEqual({
      jsonrpc: '2.0',
      id: 2,
      method: 'session/resume',
      params: { sessionId: 'chat_1', cwd: '/repo', replayFrom: { type: 'item', itemId: 'msg_agent_01' } },
    });

    socket.receive({
      jsonrpc: '2.0',
      id: 2,
      result: { _meta: { '_mainframe.dev': { itemCount: 57, fullReplay: true } } },
    });

    await expect(pending).resolves.toEqual({ _meta: { '_mainframe.dev': { itemCount: 57, fullReplay: true } } });
  });

  it('omits replayFrom when no cursor is given', async () => {
    const { client, socket } = await connected();

    void client.resume('chat_1', '');
    await flush();

    expect((socket.sent[1] as { params: unknown }).params).toEqual({ sessionId: 'chat_1', cwd: '' });
  });

  it('answers a gate under the request rpc id', async () => {
    const { client, socket } = await connected();

    client.respondPermission('gate-req_001', {
      outcome: { outcome: 'selected', optionId: 'allow-once' },
      _meta: {
        '_mainframe.dev': { controlResponse: { requestId: 'req_001', toolUseId: 'toolu_01A', behavior: 'allow' } },
      },
    });

    expect(socket.sent[1]).toEqual({
      jsonrpc: '2.0',
      id: 'gate-req_001',
      result: {
        outcome: { outcome: 'selected', optionId: 'allow-once' },
        _meta: {
          '_mainframe.dev': { controlResponse: { requestId: 'req_001', toolUseId: 'toolu_01A', behavior: 'allow' } },
        },
      },
    });
  });

  it('tells the daemon it is leaving a session', async () => {
    const { client, socket } = await connected();

    client.detach('chat_1');

    expect(socket.sent[1]).toEqual({
      jsonrpc: '2.0',
      method: '_mainframe.dev/session_detach',
      params: { sessionId: 'chat_1' },
    });
  });

  it('skips the detach notification when there is no connection to send it on', () => {
    const { client } = harness();

    expect(() => client.detach('chat_1')).not.toThrow();
  });

  it('refuses a cancel before the handshake', () => {
    const { client } = harness();

    expect(() => client.cancel('chat_1')).toThrow('[acp] not connected — call ensureConnected() first');
  });
});
