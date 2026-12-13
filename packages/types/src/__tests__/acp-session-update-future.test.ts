/**
 * Forward compatibility of the v2 reader: future and `_`-prefixed values are accepted with the
 * meaning the schema gives them, and a malformed optional field reads as omitted.
 */
import { describe, expect, it } from 'vitest';
import {
  AnySessionUpdateSchema,
  isKnownSessionUpdate,
  KnownSessionUpdateListSchema,
  SessionUpdateSchema,
  UpdateSessionNotificationSchema,
} from '../acp/update.js';

const text = { type: 'text', text: 'hi' };
const parse = (update: unknown) => SessionUpdateSchema.parse(update) as Record<string, unknown>;

describe('future values in known variants', () => {
  it.each([
    ['an unknown state', { sessionUpdate: 'state_update', state: 'unknown' }],
    ['a future state', { sessionUpdate: 'state_update', state: '_vendor.dev/warming' }],
    ['idle with no stop reason', { sessionUpdate: 'state_update', state: 'idle', stopReason: null }],
    [
      'idle with a future stop reason',
      { sessionUpdate: 'state_update', state: 'idle', stopReason: '_example.dev/new' },
    ],
    ['idle with an error stop reason', { sessionUpdate: 'state_update', state: 'idle', stopReason: 'error' }],
    [
      'the legacy Mainframe error reason',
      { sessionUpdate: 'state_update', state: 'idle', stopReason: '_mainframe.dev/error' },
    ],
    ['a paused tool', { sessionUpdate: 'tool_call_update', toolCallId: 't', status: 'paused' }],
    [
      'a future tool status and kind',
      { sessionUpdate: 'tool_call_update', toolCallId: 't', status: 'queued', kind: 'browse' },
    ],
    [
      'a future background item',
      { sessionUpdate: 'state_update', state: 'running', background: [{ type: 'cron', id: 'x' }] },
    ],
    ['a future plan type', { sessionUpdate: 'plan_update', plan: { type: 'board', planId: 'p', columns: [] } }],
    ['a future notice severity', { sessionUpdate: 'notice', severity: 'critical', title: 'Heads up' }],
    ['a future compaction status', { sessionUpdate: 'compaction_update', compactionId: 'c', status: 'paused' }],
    [
      'a future plan entry status',
      {
        sessionUpdate: 'plan_update',
        plan: { type: 'items', planId: 'p', entries: [{ content: 'x', priority: 'urgent', status: 'blocked' }] },
      },
    ],
  ])('keeps %s', (_label, update) => {
    expect(SessionUpdateSchema.parse(update)).toEqual(update);
  });

  it('reads a chunk of a future block type as nothing to append', () => {
    const chunk = { sessionUpdate: 'agent_message_chunk', messageId: 'm', content: { type: 'hologram', depth: 3 } };
    expect(parse(chunk).content).toBeNull();
    const toolChunk = { sessionUpdate: 'tool_call_content_chunk', toolCallId: 't', content: { type: 'map', z: 1 } };
    expect(parse(toolChunk).content).toBeNull();
  });

  it.each([
    [
      'future content blocks',
      { sessionUpdate: 'agent_message', messageId: 'm', content: [text, { type: 'hologram' }] },
      'content',
      [text],
    ],
    [
      'malformed content blocks',
      { sessionUpdate: 'agent_message', messageId: 'm', content: [{ type: 'image' }, text] },
      'content',
      [text],
    ],
    [
      'future tool content',
      {
        sessionUpdate: 'tool_call_update',
        toolCallId: 't',
        content: [{ type: 'map' }, { type: 'terminal', terminalId: 'x' }],
      },
      'content',
      [{ type: 'terminal', terminalId: 'x' }],
    ],
    [
      'future commands',
      {
        sessionUpdate: 'available_commands_update',
        availableCommands: [
          { type: 'macro', name: 'm', description: 'd' },
          { type: 'command', name: 'c', description: 'd' },
        ],
      },
      'availableCommands',
      [{ type: 'command', name: 'c', description: 'd' }],
    ],
    [
      'future options',
      {
        sessionUpdate: 'config_option_update',
        configOptions: [{ type: 'slider', configId: 's', name: 'S', currentValue: 3 }],
      },
      'configOptions',
      [],
    ],
    [
      'malformed locations',
      { sessionUpdate: 'tool_call_update', toolCallId: 't', locations: [{ line: 1 }, { path: '/a' }] },
      'locations',
      [{ path: '/a' }],
    ],
  ])('skips %s and keeps the rest', (_label, update, field, kept) => {
    expect(parse(update)[field]).toEqual(kept);
  });

  it('skips a future diff operation inside a known diff', () => {
    const update = {
      sessionUpdate: 'tool_call_update',
      toolCallId: 't',
      content: [
        {
          type: 'diff',
          changes: [
            { operation: 'rename', path: '/a' },
            { operation: 'add', path: '/b' },
          ],
        },
      ],
    };
    expect(parse(update).content).toEqual([{ type: 'diff', changes: [{ operation: 'add', path: '/b' }] }]);
  });
});

describe('malformed optional fields read as omitted', () => {
  it.each([
    ['a tool status', { sessionUpdate: 'tool_call_update', toolCallId: 't', status: 42 }, 'status'],
    ['tool content', { sessionUpdate: 'tool_call_update', toolCallId: 't', content: 'oops' }, 'content'],
    ['a tool name', { sessionUpdate: 'tool_call_update', toolCallId: 't', name: {} }, 'name'],
    ['message metadata', { sessionUpdate: 'agent_message', messageId: 'm', _meta: 'oops' }, '_meta'],
    ['a stop reason', { sessionUpdate: 'state_update', state: 'idle', stopReason: 7 }, 'stopReason'],
    [
      'background work',
      { sessionUpdate: 'state_update', state: 'running', background: [{ type: 'terminal' }] },
      'background',
    ],
    ['a cost', { sessionUpdate: 'usage_update', used: 1, cost: { amount: 'x' } }, 'cost'],
    ['a session title', { sessionUpdate: 'session_info_update', title: 5 }, 'title'],
    ['a terminal size', { sessionUpdate: 'terminal_update', terminalId: 'x', size: { cols: 0, rows: 1 } }, 'size'],
    ['a child state', { sessionUpdate: 'subagent_update', sessionId: 'c', state: { nope: true } }, 'state'],
  ])('%s', (_label, update, field) => {
    const parsed = parse(update);
    expect(parsed[field]).toBeUndefined();
    expect(parsed.sessionUpdate).toBe(update.sessionUpdate);
  });
});

describe('future update types', () => {
  it.each(['_vendor.dev/progress', 'agent_dream'])('parses %s as an unknown update that keeps its payload', (tag) => {
    const update = { sessionUpdate: tag, data: { nested: [1, 2] }, _meta: { a: 1 } };
    const parsed = AnySessionUpdateSchema.parse(update);
    expect(parsed).toEqual(update);
    expect(isKnownSessionUpdate(parsed)).toBe(false);
    expect(SessionUpdateSchema.safeParse(update).success).toBe(false);
  });

  it('never reads a malformed known variant as unknown', () => {
    expect(AnySessionUpdateSchema.safeParse({ sessionUpdate: 'agent_message_chunk', messageId: 'm' }).success).toBe(
      false,
    );
  });

  it('parses a notification carrying a future update', () => {
    const parsed = UpdateSessionNotificationSchema.parse({ sessionId: 's', update: { sessionUpdate: 'agent_dream' } });
    expect(parsed.update.sessionUpdate).toBe('agent_dream');
  });

  it('leaves future updates out of a page and rejects a page with a malformed known one', () => {
    const known = { sessionUpdate: 'agent_message', messageId: 'm' };
    expect(KnownSessionUpdateListSchema.parse([{ sessionUpdate: 'agent_dream' }, known])).toEqual([known]);
    expect(KnownSessionUpdateListSchema.safeParse([known, { sessionUpdate: 'agent_message' }]).success).toBe(false);
  });
});
