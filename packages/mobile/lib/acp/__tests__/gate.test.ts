import { describe, it, expect } from 'vitest';
import type { PermissionOption, RequestPermissionRequest } from '@qlan-ro/mainframe-types';
import { buildRichAnswer, pickOptionId, requestIdFromRpcId, toPendingGate } from '../gate';

const OPTIONS: PermissionOption[] = [
  { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' },
  { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
];

function gateRequest(overrides: Partial<RequestPermissionRequest> = {}): RequestPermissionRequest {
  return {
    sessionId: 'chat_1',
    title: 'Allow Bash to run?',
    subject: { type: 'tool_call', toolCall: { toolCallId: 'toolu_01A', title: 'Bash' } },
    options: OPTIONS,
    ...overrides,
  };
}

const CARRIED = {
  '_mainframe.dev': {
    controlRequest: {
      requestId: 'req_001',
      toolUseId: 'toolu_01A',
      toolName: 'Bash',
      input: { command: 'rm -rf /tmp/scratch' },
      suggestions: [
        {
          type: 'addRules',
          behavior: 'allow',
          destination: 'localSettings',
          rules: [{ toolName: 'Bash', ruleContent: 'rm -rf /tmp/scratch' }],
        },
      ],
    },
  },
};

describe('requestIdFromRpcId', () => {
  it('strips the daemon gate- prefix', () => {
    expect(requestIdFromRpcId('gate-req_001')).toBe('req_001');
  });

  it('leaves an unprefixed id alone', () => {
    expect(requestIdFromRpcId('req_001')).toBe('req_001');
  });

  it('stringifies a numeric rpc id', () => {
    expect(requestIdFromRpcId(42)).toBe('42');
  });
});

describe('toPendingGate', () => {
  it('carries the daemon controlRequest verbatim and marks the gate as not synthesized', () => {
    const gate = toPendingGate('gate-req_001', gateRequest({ _meta: CARRIED }));

    expect(gate).toEqual({
      rpcId: 'gate-req_001',
      itemId: 'toolu_01A',
      request: {
        requestId: 'req_001',
        toolUseId: 'toolu_01A',
        toolName: 'Bash',
        input: { command: 'rm -rf /tmp/scratch' },
        suggestions: [
          {
            type: 'addRules',
            behavior: 'allow',
            destination: 'localSettings',
            rules: [{ toolName: 'Bash', ruleContent: 'rm -rf /tmp/scratch' }],
          },
        ],
      },
      options: OPTIONS,
      synthesized: false,
    });
  });

  it('synthesizes a stand-in from the rpc id and the tool-call subject when _meta is absent', () => {
    const gate = toPendingGate('gate-req_007', gateRequest());

    expect(gate.synthesized).toBe(true);
    expect(gate.request).toEqual({
      requestId: 'req_007',
      toolName: 'Bash',
      toolUseId: 'toolu_01A',
      input: {},
      suggestions: [],
    });
  });

  it.each(['Bash', 'Task'])('matches the %s transcript item and answers with the native id', (title) => {
    const toolCall = { title, toolCallId: 'tool:task', _meta: { '_mainframe.dev': { sourceToolCallId: 'task' } } };
    const request = gateRequest({ subject: { type: 'tool_call', toolCall } });
    const gate = toPendingGate('gate-1', request);
    expect(gate.itemId).toBe('tool:task');
    expect(gate.request.toolUseId).toBe('task');
  });

  it('names the unknown tool and reuses the request id as the tool-use id when there is no subject', () => {
    const gate = toPendingGate('gate-req_008', gateRequest({ subject: undefined }));

    expect(gate.request).toEqual({
      requestId: 'req_008',
      toolName: '(unknown tool)',
      toolUseId: 'req_008',
      input: {},
      suggestions: [],
    });
  });

  it('synthesizes when the carried controlRequest has an empty requestId', () => {
    const request = gateRequest({
      _meta: { '_mainframe.dev': { controlRequest: { requestId: '', toolName: 'Bash' } } },
    });

    const gate = toPendingGate('gate-req_009', request);

    expect(gate.synthesized).toBe(true);
    expect(gate.request.requestId).toBe('req_009');
  });

  it('synthesizes when the _mainframe.dev namespace is not an object', () => {
    const request = gateRequest({ _meta: { '_mainframe.dev': 'nonsense' } });

    expect(toPendingGate('gate-req_010', request).synthesized).toBe(true);
  });
});

describe('pickOptionId', () => {
  it('picks the first allow option for a one-off allow', () => {
    expect(pickOptionId(OPTIONS, 'allow')).toBe('allow-once');
  });

  it('picks the allow_always option when the answer is durable and it is offered', () => {
    expect(pickOptionId(OPTIONS, 'allow', true)).toBe('allow-always');
  });

  it('falls back to the first allow option when a durable answer has no allow_always offered', () => {
    const offered: PermissionOption[] = [
      { optionId: 'yes', name: 'Yes', kind: 'allow_once' },
      { optionId: 'no', name: 'No', kind: 'reject_once' },
    ];

    expect(pickOptionId(offered, 'allow', true)).toBe('yes');
  });

  it('picks the first reject option for a deny, whatever the wire order', () => {
    const offered: PermissionOption[] = [
      { optionId: 'nope-forever', name: 'Never', kind: 'reject_always' },
      { optionId: 'nope', name: 'No', kind: 'reject_once' },
      { optionId: 'yes', name: 'Yes', kind: 'allow_once' },
    ];

    expect(pickOptionId(offered, 'deny')).toBe('nope-forever');
  });

  it('ignores unknown kinds and falls back to allow-once when nothing allow-shaped is offered', () => {
    const offered: PermissionOption[] = [{ optionId: 'defer', name: 'Ask the owner', kind: 'escalate' }];

    expect(pickOptionId(offered, 'allow')).toBe('allow-once');
  });

  it('falls back to reject-once when nothing reject-shaped is offered', () => {
    const offered: PermissionOption[] = [{ optionId: 'yes', name: 'Yes', kind: 'allow_once' }];

    expect(pickOptionId(offered, 'deny')).toBe('reject-once');
  });
});

describe('buildRichAnswer', () => {
  it('wraps the plain option id and the full ControlResponse under the mainframe namespace', () => {
    const controlResponse = {
      requestId: 'req_001',
      toolUseId: 'toolu_01A',
      toolName: 'Bash',
      behavior: 'allow' as const,
      updatedInput: { command: 'ls' },
    };

    expect(buildRichAnswer('allow-once', controlResponse)).toEqual({
      outcome: { outcome: 'selected', optionId: 'allow-once' },
      _meta: { '_mainframe.dev': { controlResponse } },
    });
  });
});
