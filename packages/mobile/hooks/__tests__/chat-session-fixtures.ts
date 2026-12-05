/**
 * Shared chat/gate fixtures for the `useChatSession` suites. Not a
 * `*.test.ts`, so vitest's include glob never collects it as a suite.
 */
import type { Chat, PermissionOption } from '@qlan-ro/mainframe-types';
import type { PendingGate } from '../../lib/acp/gate';

export const CHAT: Chat = { id: 'chat-1', adapterId: 'claude' } as Chat;

export const OPTIONS: PermissionOption[] = [
  { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' },
  { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
];

export const GATE: PendingGate = {
  itemId: 'tool:call',
  rpcId: 'gate-req_001',
  request: {
    requestId: 'req_001',
    toolUseId: 'toolu_01A',
    toolName: 'Bash',
    input: { command: 'ls' },
    suggestions: [{ type: 'addRules', behavior: 'allow', destination: 'localSettings', rules: [{ toolName: 'Bash' }] }],
  },
  options: OPTIONS,
  synthesized: false,
};
