import { describe, it, expect } from 'vitest';
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';
import type { AccumulatedItem } from '../item-accumulator';
import { projectDisplayMessages } from '../project-display';
import { FIRST_SEEN, message, meta, thought, toolCall } from './projection-fixtures';

function project(items: AccumulatedItem[], queued: QueuedMessageRef[] = []) {
  return projectDisplayMessages({ chatId: 'chat_1', items, queued, firstSeenAt: () => FIRST_SEEN });
}

describe('projectDisplayMessages containers', () => {
  it('folds every item sharing a containerId into one assistant message, in arrival order', () => {
    const items = [
      thought('msg_1-thought', 'weighing options', { containerId: 'dmsg_1' }),
      message('msg_1', 'Running the tests', { containerId: 'dmsg_1', timestamp: '2026-09-01T10:00:00.000Z' }),
    ];

    expect(project(items)).toEqual([
      {
        id: 'dmsg_1',
        chatId: 'chat_1',
        type: 'assistant',
        content: [
          {
            type: 'thinking',
            thinking: 'weighing options',
            segment: { itemId: 'msg_1-thought', key: '["msg_1-thought",0]', origin: 'live', streaming: false },
          },
          {
            type: 'text',
            text: 'Running the tests',
            segment: { itemId: 'msg_1', key: '["msg_1",0]', origin: 'live', streaming: false },
          },
        ],
        timestamp: '2026-09-01T10:00:00.000Z',
      },
    ]);
  });

  it('falls back to the item id as the container id', () => {
    expect(project([message('msg_1', 'hi')])[0]!.id).toBe('msg_1');
  });

  it('keeps containers in first-seen order', () => {
    const items = [
      message('msg_2', 'second', { containerId: 'dmsg_2' }),
      message('msg_1', 'first', { containerId: 'dmsg_1' }),
      message('msg_3', 'still second', { containerId: 'dmsg_2' }),
    ];

    expect(project(items).map((m) => m.id)).toEqual(['dmsg_2', 'dmsg_1']);
  });

  it('falls back to the firstSeenAt timestamp when no item carries one', () => {
    expect(project([message('msg_1', 'hi')])[0]!.timestamp).toBe(FIRST_SEEN);
  });

  it('copies messageMeta onto the message metadata', () => {
    const items = [
      message('msg_1', 'done', { containerId: 'dmsg_1', messageMeta: { cost_usd: 0.12, model: 'sonnet' } }),
    ];

    expect(project(items)[0]!.metadata).toEqual({ cost_usd: 0.12, model: 'sonnet' });
  });

  it('leaves metadata off a message with no messageMeta', () => {
    expect(project([message('msg_1', 'hi')])[0]).not.toHaveProperty('metadata');
  });
});

describe('projectDisplayMessages message types', () => {
  it('types a user-role message as user', () => {
    expect(project([message('msg_1', 'hello', {}, 'user')])[0]!.type).toBe('user');
  });

  it('types a system-kind message as system', () => {
    expect(project([message('msg_1', 'compacted the context', { kind: 'system' })])[0]!.type).toBe('system');
  });

  it('renders an error container as one error leaf carrying errorText', () => {
    const items = [message('msg_1', 'raw text', { kind: 'error', errorText: 'Adapter died' })];

    expect(project(items)[0]).toMatchObject({
      type: 'error',
      content: [{ type: 'error', message: 'Adapter died' }],
    });
  });

  it('falls back to the message text when an error carries no errorText', () => {
    const items = [message('msg_1', 'exit status 1', { kind: 'error' })];

    expect(project(items)[0]!.content).toEqual([{ type: 'error', message: 'exit status 1' }]);
  });

  it('falls back to a generic error line when neither errorText nor text is there', () => {
    const items: AccumulatedItem[] = [
      { kind: 'message', origin: 'live', id: 'msg_1', role: 'agent', content: [], meta: meta({ kind: 'error' }) },
    ];

    expect(project(items)[0]!.content).toEqual([{ type: 'error', message: 'An error occurred' }]);
  });

  it('types a container as assistant when only a tool call is in it', () => {
    expect(project([toolCall('toolu_01', {}, { containerId: 'dmsg_1' })])[0]!.type).toBe('assistant');
  });
});

describe('projectDisplayMessages leaves', () => {
  it('renders text and image blocks in block order', () => {
    const items: AccumulatedItem[] = [
      {
        kind: 'message',
        origin: 'live',
        id: 'msg_1',
        role: 'agent',
        content: [
          { type: 'text', text: 'here it is' },
          { type: 'image', data: 'AAA', mimeType: 'image/png' },
        ],
        meta: meta({}),
      },
    ];

    expect(project(items)[0]!.content).toEqual([
      {
        type: 'text',
        text: 'here it is',
        segment: { itemId: 'msg_1', key: '["msg_1",0]', origin: 'live', streaming: false },
      },
      { type: 'image', mediaType: 'image/png', data: 'AAA' },
    ]);
  });

  it('joins a thought’s text blocks into one thinking leaf', () => {
    const items: AccumulatedItem[] = [
      {
        kind: 'thought',
        origin: 'live',
        id: 'msg_1-thought',
        content: [
          { type: 'text', text: 'first ' },
          { type: 'text', text: 'second' },
        ],
        meta: meta({ containerId: 'dmsg_1' }),
      },
    ];

    expect(project(items)[0]!.content).toEqual([
      {
        type: 'thinking',
        thinking: 'first second',
        segment: { itemId: 'msg_1-thought', key: '["msg_1-thought",0]', origin: 'live', streaming: false },
      },
    ]);
  });

  it('drops an empty thought instead of rendering a blank bubble', () => {
    const items: AccumulatedItem[] = [
      { kind: 'thought', origin: 'live', id: 'msg_1-thought', content: [], meta: meta({}) },
    ];

    expect(project(items)[0]!.content).toEqual([]);
  });

  it('appends a skill_loaded leaf after the message text', () => {
    const items = [
      message('msg_1', 'loading', {
        skillLoaded: { skillName: 'unslop', path: '/skills/unslop', content: '# Unslop' },
      }),
    ];

    expect(project(items)[0]!.content).toEqual([
      {
        type: 'text',
        text: 'loading',
        segment: { itemId: 'msg_1', key: '["msg_1",0]', origin: 'live', streaming: false },
      },
      { type: 'skill_loaded', skillName: 'unslop', path: '/skills/unslop', content: '# Unslop' },
    ]);
  });

  it('appends a compaction node for a compacted item', () => {
    const items = [message('msg_1', 'context compacted', { isCompacted: true })];

    expect(project(items)[0]!.content).toEqual([
      {
        type: 'text',
        text: 'context compacted',
        segment: { itemId: 'msg_1', key: '["msg_1",0]', origin: 'live', streaming: false },
      },
      { type: 'compaction' },
    ]);
  });

  it('keeps the rest of the meta when one field is the wrong type', () => {
    const items: AccumulatedItem[] = [
      {
        kind: 'message',
        origin: 'live',
        id: 'msg_1',
        role: 'agent',
        content: [],
        meta: meta({ isCompacted: 'yes', containerId: 'dmsg_1' } as never),
      },
    ];

    expect(project(items)[0]!.id).toBe('dmsg_1');
    expect(project(items)[0]!.content).toEqual([]);
  });
});

describe('projectDisplayMessages subagent children', () => {
  it('never renders a child item as its own container', () => {
    const items = [
      toolCall('toolu_task', { title: 'Task' }, { containerId: 'dmsg_1', subagent: true }),
      message('msg_child', 'inner work', { containerId: 'dmsg_9', parentToolCallId: 'toolu_task' }),
    ];

    expect(project(items).map((m) => m.id)).toEqual(['dmsg_1']);
  });

  it('drops an orphan child whose parent tool call is not in the transcript', () => {
    const items = [
      message('msg_1', 'visible', { containerId: 'dmsg_1' }),
      message('msg_orphan', 'lost', { parentToolCallId: 'toolu_gone' }),
    ];

    expect(project(items)).toEqual([
      {
        id: 'dmsg_1',
        chatId: 'chat_1',
        type: 'assistant',
        content: [
          {
            type: 'text',
            text: 'visible',
            segment: { itemId: 'msg_1', key: '["msg_1",0]', origin: 'live', streaming: false },
          },
        ],
        timestamp: FIRST_SEEN,
      },
    ]);
  });
});

describe('projectDisplayMessages queued prompts', () => {
  const ref: QueuedMessageRef = {
    messageId: 'dmsg_0003',
    chatId: 'chat_1',
    uuid: 'a1b2c3d4',
    content: 'Continue with the fix',
    timestamp: '2026-07-08T10:15:30.000Z',
  };

  it('appends every queued ref as a flagged user message after the transcript', () => {
    const result = project([message('msg_1', 'working', { containerId: 'dmsg_1' })], [ref]);

    expect(result[1]).toEqual({
      id: 'dmsg_0003',
      chatId: 'chat_1',
      type: 'user',
      content: [{ type: 'text', text: 'Continue with the fix' }],
      timestamp: '2026-07-08T10:15:30.000Z',
      metadata: { queued: true },
    });
  });

  it('carries the pause reason on a held message', () => {
    const paused = { ...ref, pauseReason: 'Interrupted' };
    expect(project([], [paused])[0]?.metadata).toEqual({
      queued: true,
      pauseReason: 'Interrupted',
    });
  });

  it('flags a head held by background work for Send now', () => {
    const held = { ...ref, pauseReason: 'Waiting for background agents', heldByWork: true };
    expect(project([], [held])[0]?.metadata).toEqual({
      queued: true,
      pauseReason: 'Waiting for background agents',
      queueHeldByWork: true,
    });
  });

  it('blocks successors of an unconfirmed or rejected head', () => {
    const head = { ...ref, delivery: 'unconfirmed', attachmentIds: ['att_1'] };
    const second = { ...ref, messageId: 'dmsg_0004', uuid: 'other' };
    const [first, tail] = project([], [head, second]);
    expect(first?.metadata).toEqual({ queued: true, queueDelivery: 'unconfirmed', queueAttachmentIds: ['att_1'] });
    expect(tail?.metadata).toEqual({ queued: true, queueBlocked: true });
    const rejected = { ...head, delivery: 'rejected' };
    expect(project([], [rejected, second])[1]?.metadata).toEqual({ queued: true, queueBlocked: true });
  });

  it('sorts queue snapshots by timestamp and skips steered refs', () => {
    const second: QueuedMessageRef = {
      ...ref,
      messageId: 'dmsg_0004',
      content: 'And then ship it',
      timestamp: '2026-07-08T10:15:31.000Z',
    };
    const steered = { ...ref, messageId: 'steered', steered: true };

    expect(project([], [second, steered, ref]).map((m) => m.id)).toEqual(['dmsg_0003', 'dmsg_0004']);
  });

  it('does not show a queued ref once the transcript holds the prompt it announced', () => {
    const second: QueuedMessageRef = { ...ref, messageId: 'dmsg_0004', content: 'And then ship it' };
    const dequeued = message('dmsg_0003', 'Continue with the fix', { containerId: 'dmsg_0003' }, 'user');

    const result = project([dequeued], [ref, second]);

    expect(result.map((m) => m.id)).toEqual(['dmsg_0003', 'dmsg_0004']);
    expect(result[0]?.metadata?.queued).toBeUndefined();
    expect(result[1]?.metadata).toEqual({ queued: true });
  });

  it('projects an empty transcript with an empty queue as no messages', () => {
    expect(project([], [])).toEqual([]);
  });
});

describe('projectDisplayMessages provider switch dividers', () => {
  const marker = {
    segmentId: 'seg_2',
    kind: 'provider_switch' as const,
    fromAdapterId: 'claude',
    fromAdapterName: 'Claude',
    toAdapterId: 'codex',
    toAdapterName: 'Codex',
    toModel: null,
    resumed: false,
    previous: {
      adapterId: 'claude',
      model: null,
      turnCount: 2,
      totalCost: 0,
      totalTokensInput: 10,
      totalTokensOutput: 4,
    },
    handoff: null,
  };

  it('projects the divider as a system message carrying the marker, with the fallback label as its text', () => {
    const items = [
      message('divider_1', 'Switched to Codex · context hands off with your next message', {
        containerId: 'dmsg_div',
        providerSwitch: marker,
      }),
    ];

    const [projected] = project(items);

    expect(projected).toMatchObject({
      id: 'dmsg_div',
      type: 'system',
      content: [{ type: 'text', text: 'Switched to Codex · context hands off with your next message' }],
      metadata: { providerSwitch: expect.objectContaining({ segmentId: 'seg_2', toAdapterName: 'Codex' }) },
    });
  });

  it('keeps an ordinary message free of a marker', () => {
    expect(project([message('msg_1', 'hi')])[0]!.metadata).toBeUndefined();
  });
});
