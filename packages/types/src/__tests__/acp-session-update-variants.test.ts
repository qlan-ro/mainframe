/**
 * `SessionUpdateSchema` against the pinned v2 schema: one valid example per named variant, the
 * fields each variant adds, and known variants whose required data is malformed.
 */
import { describe, expect, it } from 'vitest';
import { SESSION_UPDATE_TYPES, SessionUpdateSchema, type SessionUpdateType } from '../acp/update.js';

const text = { type: 'text', text: 'hi' };

const minimal: Record<SessionUpdateType, Record<string, unknown>> = {
  user_message_chunk: { messageId: 'm', content: text },
  user_message: { messageId: 'm' },
  agent_message_chunk: { messageId: 'm', content: text },
  agent_message: { messageId: 'm', content: [text] },
  agent_thought_chunk: { messageId: 'm', content: text },
  agent_thought: { messageId: 'm' },
  state_update: { state: 'running' },
  tool_call_content_chunk: { toolCallId: 't', content: { type: 'content', content: text } },
  tool_call_update: { toolCallId: 't' },
  terminal_update: { terminalId: 'term' },
  terminal_output_chunk: { terminalId: 'term', data: 'YQo=' },
  plan_update: { plan: { type: 'items', planId: 'p', entries: [] } },
  plan_removed: { planId: 'p' },
  available_commands_update: { availableCommands: [] },
  config_option_update: { configOptions: [] },
  session_info_update: {},
  usage_update: {},
  notice: { severity: 'info', title: 'Ready' },
  compaction_update: { compactionId: 'c' },
  compaction_summary_chunk: { compactionId: 'c', content: text },
  replay_complete: {},
  subagent_update: { sessionId: 'child' },
  session_message: { messageId: 'm' },
  session_message_chunk: { messageId: 'm', content: text },
};

const rich: Array<[string, Record<string, unknown>]> = [
  [
    'every content block type',
    {
      sessionUpdate: 'user_message',
      messageId: 'm',
      content: [
        text,
        { type: 'image', data: 'AA', mimeType: 'image/png', uri: 'file:///a.png' },
        { type: 'audio', data: 'AA', mimeType: 'audio/wav' },
        { type: 'resource_link', name: 'a', uri: 'file:///a', title: 'A', size: 3, icons: [{ src: 'i' }] },
        { type: 'resource', resource: { uri: 'file:///a', text: 'body' } },
        { type: 'resource', resource: { uri: 'file:///b', blob: 'AA', mimeType: 'application/octet-stream' } },
      ],
    },
  ],
  [
    'idle with an error stop reason',
    { sessionUpdate: 'state_update', state: 'idle', stopReason: 'error', error: { code: -32603, message: 'boom' } },
  ],
  [
    'background work on a state',
    {
      sessionUpdate: 'state_update',
      state: 'idle',
      background: [
        { type: 'terminal', terminalId: 'term' },
        { type: 'tool_call', toolCallId: 't' },
        { type: 'subagent', sessionId: 'child' },
      ],
    },
  ],
  [
    'a full tool call',
    {
      sessionUpdate: 'tool_call_update',
      toolCallId: 't',
      name: 'Bash',
      title: 'List files',
      kind: 'execute',
      status: 'paused',
      capabilities: { cancel: {} },
      locations: [{ path: '/a', line: 3 }],
      rawInput: { cmd: 'ls' },
      content: [
        { type: 'content', content: text },
        {
          type: 'diff',
          changes: [{ operation: 'move', oldPath: '/a', path: '/b' }],
          patch: { format: 'git_patch', text: '' },
        },
        { type: 'terminal', terminalId: 'term' },
        { type: 'session', sessionId: 'child' },
      ],
    },
  ],
  [
    'a full terminal',
    {
      sessionUpdate: 'terminal_update',
      terminalId: 'term',
      command: 'ls',
      cwd: '/w',
      output: { data: 'YQo=' },
      exitStatus: { exitCode: 0 },
      size: { cols: 80, rows: 24 },
      capabilities: { cancel: {} },
    },
  ],
  [
    'a markdown plan',
    { sessionUpdate: 'plan_update', plan: { type: 'markdown', planId: 'p', content: '# Plan', path: '/p.md' } },
  ],
  [
    'plan items',
    {
      sessionUpdate: 'plan_update',
      plan: { type: 'items', planId: 'p', entries: [{ content: 'step', priority: 'high', status: 'in_progress' }] },
    },
  ],
  [
    'commands with input',
    {
      sessionUpdate: 'available_commands_update',
      availableCommands: [
        { type: 'command', name: 'review', description: 'Review', input: { type: 'text', hint: 'path' } },
      ],
    },
  ],
  [
    'select and boolean options',
    {
      sessionUpdate: 'config_option_update',
      configOptions: [
        {
          type: 'select',
          configId: 'model',
          name: 'Model',
          category: 'model',
          currentValue: 'a',
          options: [{ value: 'a', name: 'A' }],
        },
        {
          type: 'select',
          configId: 'mode',
          name: 'Mode',
          currentValue: 'x',
          options: [{ groupId: 'g', name: 'G', options: [{ value: 'x', name: 'X' }] }],
        },
        { type: 'boolean', configId: 'fast', name: 'Fast', currentValue: true },
      ],
    },
  ],
  ['a session title', { sessionUpdate: 'session_info_update', title: 'Title', updatedAt: '2026-12-13T00:00:00Z' }],
  ['cost-only usage', { sessionUpdate: 'usage_update', cost: { currency: 'USD', amount: 1 } }],
  ['cleared usage', { sessionUpdate: 'usage_update', used: null, size: null, cost: null }],
  [
    'a compaction summary',
    { sessionUpdate: 'compaction_update', compactionId: 'c', status: 'completed', summary: [text] },
  ],
  [
    'a child with state',
    {
      sessionUpdate: 'subagent_update',
      sessionId: 'child',
      title: 'Reviewer',
      cwd: '/w',
      additionalDirectories: ['/x'],
      capabilities: { cancel: {} },
      state: { state: 'idle', stopReason: 'end_turn' },
    },
  ],
  [
    'an inter-session message',
    {
      sessionUpdate: 'session_message',
      messageId: 'm',
      senderSessionId: 'a',
      recipientSessionId: 'b',
      senderMessageId: 'x',
      content: [text],
    },
  ],
];

const malformed: Array<[string, unknown]> = [
  ['not an object', 'text'],
  ['no tag', { messageId: 'm', content: text }],
  ['a non-string tag', { sessionUpdate: 7 }],
  ['a chunk without its message', { sessionUpdate: 'user_message_chunk', content: text }],
  ['a chunk without content', { sessionUpdate: 'agent_message_chunk', messageId: 'm' }],
  [
    'a known block missing its data',
    { sessionUpdate: 'agent_message_chunk', messageId: 'm', content: { type: 'audio' } },
  ],
  ['a numeric message id', { sessionUpdate: 'agent_message', messageId: 5 }],
  ['a state without its state', { sessionUpdate: 'state_update' }],
  ['a tool call without its id', { sessionUpdate: 'tool_call_update' }],
  [
    'a terminal reference without its id',
    { sessionUpdate: 'tool_call_content_chunk', toolCallId: 't', content: { type: 'terminal' } },
  ],
  ['negative usage', { sessionUpdate: 'usage_update', used: -1 }],
  ['fractional usage', { sessionUpdate: 'usage_update', size: 1.5 }],
  ['terminal output without data', { sessionUpdate: 'terminal_output_chunk', terminalId: 'term' }],
  ['a plan without content', { sessionUpdate: 'plan_update' }],
  ['a future plan type without its id', { sessionUpdate: 'plan_update', plan: { type: 'board' } }],
  ['a removal without its id', { sessionUpdate: 'plan_removed' }],
  ['commands that are not a list', { sessionUpdate: 'available_commands_update', availableCommands: {} }],
  ['options that are not a list', { sessionUpdate: 'config_option_update' }],
  ['a notice with an empty title', { sessionUpdate: 'notice', severity: 'info', title: '' }],
  ['a compaction without its id', { sessionUpdate: 'compaction_update' }],
  ['a subagent without its session', { sessionUpdate: 'subagent_update' }],
  ['a subagent with a non-path cwd', { sessionUpdate: 'subagent_update', sessionId: 'c', cwd: 5 }],
  ['a session message chunk without content', { sessionUpdate: 'session_message_chunk', messageId: 'm' }],
];

describe('SessionUpdateSchema (ACP v2 beta.7)', () => {
  it('names all 24 standard variants', () => {
    expect(SESSION_UPDATE_TYPES).toHaveLength(24);
    expect(Object.keys(minimal).sort()).toEqual([...SESSION_UPDATE_TYPES].sort());
  });

  it.each(SESSION_UPDATE_TYPES)('accepts a minimal %s', (tag) => {
    const update = { sessionUpdate: tag, ...minimal[tag] };
    expect(SessionUpdateSchema.parse(update)).toEqual(update);
  });

  it.each(rich)('accepts %s and keeps every field', (_label, update) => {
    expect(SessionUpdateSchema.parse(update)).toEqual(update);
  });

  it.each(malformed)('rejects %s', (_label, update) => {
    expect(SessionUpdateSchema.safeParse(update).success).toBe(false);
  });
});
