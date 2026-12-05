import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { ControlResponse } from '@qlan-ro/mainframe-types';
import { ChatSession } from '../session';
import { FakeSessionClient, fakeSink, gateRequest } from './session-kit';

const ANSWER: ControlResponse = {
  requestId: 'req_001',
  toolUseId: 'toolu_01A',
  toolName: 'Bash',
  behavior: 'allow',
  updatedInput: { command: 'ls' },
};

let client: FakeSessionClient;
let sink: ReturnType<typeof fakeSink>;
let session: ChatSession;

beforeEach(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  client = new FakeSessionClient();
  sink = fakeSink();
  session = new ChatSession('chat_1', sink);
  await session.attach(client);
});

afterEach(() => vi.restoreAllMocks());

describe('ChatSession incoming gates', () => {
  it('hands the sink the carried control request, the offered options, and the rpc id', () => {
    client.emitGate('gate-req_001', gateRequest());

    expect(sink.setGate).toHaveBeenCalledTimes(1);
    expect(sink.setGate).toHaveBeenCalledWith({
      rpcId: 'gate-req_001',
      itemId: 'toolu_01A',
      request: {
        requestId: 'req_001',
        toolUseId: 'toolu_01A',
        toolName: 'Bash',
        input: { command: 'ls' },
        suggestions: [],
      },
      options: [
        { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
        { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
      ],
      synthesized: false,
    });
  });

  it('synthesizes a stand-in request when the gate carries no controlRequest', () => {
    const { _meta: _dropped, ...bare } = gateRequest();

    client.emitGate('gate-req_002', bare);

    expect(sink.setGate).toHaveBeenCalledWith(
      expect.objectContaining({
        synthesized: true,
        request: {
          requestId: 'req_002',
          toolName: 'Bash',
          toolUseId: 'toolu_01A',
          input: {},
          suggestions: [],
        },
      }),
    );
  });

  it('ignores a gate opened on another session', () => {
    client.emitGate('gate-req_003', gateRequest('chat_other'));

    expect(sink.setGate).not.toHaveBeenCalled();
  });

  it('clears the gate when it resolves elsewhere', () => {
    client.emitGate('gate-req_001', gateRequest());
    sink.setGate.mockClear();

    client.emitGateResolved('chat_1', 'gate-req_001');

    expect(sink.setGate).toHaveBeenCalledWith(null);
  });

  it('ignores a gate resolution for another session', () => {
    client.emitGate('gate-req_001', gateRequest());
    sink.setGate.mockClear();

    client.emitGateResolved('chat_other', 'gate-req_001');

    expect(sink.setGate).not.toHaveBeenCalled();
  });
});

describe('ChatSession answerGate', () => {
  it('replies under the rpc id the gate arrived on, even a numeric one', () => {
    client.emitGate(42, gateRequest());

    session.answerGate(ANSWER, 'allow-once');

    expect(client.respondPermission).toHaveBeenCalledWith(42, {
      outcome: { outcome: 'selected', optionId: 'allow-once' },
      _meta: { '_mainframe.dev': { controlResponse: ANSWER } },
    });
  });

  it('clears the open gate after answering', () => {
    client.emitGate('gate-req_001', gateRequest());
    sink.setGate.mockClear();

    session.answerGate(ANSWER, 'allow-once');

    expect(sink.setGate).toHaveBeenCalledWith(null);
  });

  it('falls back to the gate-{requestId} id when no gate was recorded', () => {
    session.answerGate(ANSWER, 'reject-once');

    expect(client.respondPermission).toHaveBeenCalledWith('gate-req_001', {
      outcome: { outcome: 'selected', optionId: 'reject-once' },
      _meta: { '_mainframe.dev': { controlResponse: ANSWER } },
    });
  });

  it('falls back after the gate resolved elsewhere, since its rpc id was dropped', () => {
    client.emitGate(42, gateRequest());
    client.emitGateResolved('chat_1', 'gate-req_001');

    session.answerGate(ANSWER, 'allow-once');

    expect(client.respondPermission.mock.calls[0]![0]).toBe('gate-req_001');
  });

  it('answers only once under the recorded id — a repeat falls back', () => {
    client.emitGate(42, gateRequest());

    session.answerGate(ANSWER, 'allow-once');
    session.answerGate(ANSWER, 'allow-once');

    expect(client.respondPermission.mock.calls.map((c) => c[0])).toEqual([42, 'gate-req_001']);
  });

  it('carries a deny answer with its message verbatim', () => {
    client.emitGate('gate-req_001', gateRequest());
    const denial: ControlResponse = { ...ANSWER, behavior: 'deny', message: 'too risky' };

    session.answerGate(denial, 'reject-once');

    expect(client.respondPermission).toHaveBeenCalledWith('gate-req_001', {
      outcome: { outcome: 'selected', optionId: 'reject-once' },
      _meta: { '_mainframe.dev': { controlResponse: denial } },
    });
  });
});
