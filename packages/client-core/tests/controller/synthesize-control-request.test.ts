import { expect, it } from 'vitest';
import type { ControlRequest, RequestPermissionRequest } from '@qlan-ro/mainframe-types';
import { resolveGateControlRequest } from '../../src/controller/synthesize-control-request';

const toolCall = (call: object) => ({ subject: { type: 'tool_call', toolCall: call } });
const CARRIED: ControlRequest = {
  requestId: 'req-1',
  toolName: 'Bash',
  toolUseId: 'tu-1',
  input: { command: 'ls' },
  suggestions: [],
};
const UNKNOWN = '(unknown tool)';

it('keeps the carried ControlRequest when it has a usable requestId', () => {
  const request: RequestPermissionRequest = { sessionId: 'chat-1', title: 'Allow?', options: [] };
  expect(resolveGateControlRequest('gate-req-1', request, CARRIED)).toEqual({ control: CARRIED, synthesized: false });
});

it.each<[string, string | number, object, unknown, Partial<ControlRequest>]>([
  ['nothing carried', 'gate-r', {}, undefined, { requestId: 'r', toolName: UNKNOWN, toolUseId: 'r' }],
  ['no carried requestId', 'gate-r', {}, { toolName: 'Bash' }, { requestId: 'r', toolName: UNKNOWN, toolUseId: 'r' }],
  ['an unprefixed rpc id', 42, {}, undefined, { requestId: '42', toolName: UNKNOWN, toolUseId: '42' }],
  [
    'a tool call subject',
    'gate-r',
    toolCall({ toolCallId: 'tu-7', title: 'Write' }),
    undefined,
    { requestId: 'r', toolName: 'Write', toolUseId: 'tu-7' },
  ],
  [
    'a tool call with a programmatic name beside its title',
    'gate-r',
    toolCall({ toolCallId: 'tu-8', name: 'Bash', title: 'Run the tests' }),
    undefined,
    { requestId: 'r', toolName: 'Bash', toolUseId: 'tu-8' },
  ],
  [
    'a namespaced tool call',
    'gate-r',
    toolCall({ toolCallId: 'tool:exec', title: 'Read', _meta: { '_mainframe.dev': { sourceToolCallId: 'exec' } } }),
    undefined,
    { requestId: 'r', toolName: 'Read', toolUseId: 'exec' },
  ],
])('synthesizes a stand-in from %s', (_name, rpcId, subject, carried, control) => {
  const request = { sessionId: 'chat-1', title: 'Allow Write to run?', options: [], ...subject };
  expect(
    resolveGateControlRequest(rpcId, request as RequestPermissionRequest, carried as ControlRequest | undefined),
  ).toEqual({ control: { input: {}, suggestions: [], ...control }, synthesized: true });
});
