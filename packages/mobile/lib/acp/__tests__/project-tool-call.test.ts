import { describe, it, expect } from 'vitest';
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';
import type { AccumulatedItem } from '../item-accumulator';
import { projectDisplayMessages } from '../project-display';
import { FIRST_SEEN, message, textResult, toolCall } from './projection-fixtures';

function contentOf(items: AccumulatedItem[], queued: QueuedMessageRef[] = []) {
  return projectDisplayMessages({ chatId: 'chat_1', items, queued, firstSeenAt: () => FIRST_SEEN })[0]!.content;
}

describe('tool call nodes', () => {
  it('projects a tool call with its title, raw input, and joined text result', () => {
    const item = toolCall('toolu_01', {
      title: 'Bash',
      toolKind: 'execute',
      rawInput: { command: 'ls -al' },
      content: [textResult('total 0\n'), textResult('drwxr-xr-x')],
    });

    expect(contentOf([item])).toEqual([
      {
        type: 'tool_call',
        id: 'toolu_01',
        name: 'Bash',
        input: { command: 'ls -al' },
        category: 'progress',
        result: { content: 'total 0\ndrwxr-xr-x', isError: false },
        compact: { status: 'completed' },
      },
    ]);
  });

  it('falls back to the tool call id when no title arrived', () => {
    expect(contentOf([toolCall('toolu_01', { title: undefined })])).toEqual([
      {
        type: 'tool_call',
        id: 'toolu_01',
        name: 'toolu_01',
        input: { command: 'ls' },
        category: 'default',
        result: undefined,
        compact: { status: 'completed' },
      },
    ]);
  });

  it('treats a non-object rawInput as no input', () => {
    expect(contentOf([toolCall('toolu_01', { rawInput: 'ls -al' })])[0]).toMatchObject({ input: {} });
  });

  it('maps every tool kind to its display category', () => {
    const kinds = ['search', 'execute', 'think', 'read', 'edit', undefined] as const;

    const categories = kinds.map(
      (kind) => (contentOf([toolCall(`toolu_${kind}`, { toolKind: kind })])[0] as { category: string }).category,
    );

    expect(categories).toEqual(['explore', 'progress', 'subagent', 'default', 'default', 'default']);
  });
});

describe('tool call results', () => {
  it('omits the result while a tool call has no content yet', () => {
    expect(
      (contentOf([toolCall('toolu_01', { status: 'in_progress', content: [] })])[0] as { result?: unknown }).result,
    ).toBeUndefined();
  });

  it('reports an empty failed tool call as an empty error result', () => {
    expect(
      (contentOf([toolCall('toolu_01', { status: 'failed', content: [] })])[0] as { result: unknown }).result,
    ).toEqual({ content: '', isError: true });
  });

  it('flags a failed tool call that did produce output', () => {
    const item = toolCall('toolu_01', { status: 'failed', content: [textResult('command not found')] });

    expect((contentOf([item])[0] as { result: unknown }).result).toEqual({
      content: 'command not found',
      isError: true,
    });
  });

  it('carries the truncation marker from the result text block', () => {
    const item = toolCall('toolu_01', {
      content: [textResult('first 2 KB…', { '_mainframe.dev': { truncated: true, fullBytes: 148_320 } })],
    });

    expect((contentOf([item])[0] as { result: unknown }).result).toEqual({
      content: 'first 2 KB…',
      isError: false,
      truncated: true,
      fullBytes: 148_320,
    });
  });

  it('ignores a truncation marker that says it did not truncate', () => {
    const item = toolCall('toolu_01', {
      content: [textResult('all of it', { '_mainframe.dev': { truncated: false, fullBytes: 9 } })],
    });

    expect((contentOf([item])[0] as { result: unknown }).result).toEqual({ content: 'all of it', isError: false });
  });

  it('carries the AskUserQuestion answers from the result text block', () => {
    const answers = [{ question: 'Which branch?', answer: ['main'], preview: 'main' }];
    const item = toolCall('toolu_01', {
      title: 'AskUserQuestion',
      content: [textResult('answered', { '_mainframe.dev': { askUserQuestion: answers } })],
    });

    expect((contentOf([item])[0] as { result: { askUserQuestion: unknown } }).result.askUserQuestion).toEqual(answers);
  });

  it('carries the structured diff and both file texts from a diff entry', () => {
    const structuredPatch = [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 2, lines: ['-a', '+a', '+b'] }];
    const item = toolCall('toolu_01', {
      title: 'Edit',
      toolKind: 'edit',
      content: [
        textResult('Edited src/app.ts'),
        {
          type: 'diff',
          changes: [{ operation: 'modify', path: 'src/app.ts' }],
          patch: { format: 'git_patch', text: '--- a\n+++ b\n' },
          _meta: { '_mainframe.dev': { structuredPatch, originalFile: 'a\n', modifiedFile: 'a\nb\n' } },
        },
      ],
    });

    expect((contentOf([item])[0] as { result: unknown }).result).toEqual({
      content: 'Edited src/app.ts',
      isError: false,
      structuredPatch,
      originalFile: 'a\n',
      modifiedFile: 'a\nb\n',
    });
  });

  it('ignores a diff entry whose fidelity meta is missing', () => {
    const item = toolCall('toolu_01', {
      content: [
        textResult('Edited src/app.ts'),
        { type: 'diff', changes: [{ operation: 'modify', path: 'src/app.ts' }] },
      ],
    });

    expect((contentOf([item])[0] as { result: unknown }).result).toEqual({
      content: 'Edited src/app.ts',
      isError: false,
    });
  });
});

describe('tool groups', () => {
  it('collapses consecutive tool calls sharing a groupId into one tool_group', () => {
    const items = [
      toolCall('toolu_01', { title: 'Read' }, { containerId: 'dmsg_1', groupId: 'toolu_01' }),
      toolCall('toolu_02', { title: 'Read' }, { containerId: 'dmsg_1', groupId: 'toolu_01' }),
    ];

    const content = contentOf(items);

    expect(content).toHaveLength(1);
    expect(content[0]).toMatchObject({ type: 'tool_group' });
    expect((content[0] as { calls: Array<{ id: string }> }).calls.map((c) => c.id)).toEqual(['toolu_01', 'toolu_02']);
  });

  it('places the group at the first member’s position', () => {
    const items = [
      message('msg_0', 'before', { containerId: 'dmsg_1' }),
      toolCall('toolu_01', {}, { containerId: 'dmsg_1', groupId: 'g1' }),
      toolCall('toolu_02', {}, { containerId: 'dmsg_1', groupId: 'g1' }),
      message('msg_1', 'after', { containerId: 'dmsg_1' }),
    ];

    expect(contentOf(items).map((c) => c.type)).toEqual(['text', 'tool_group', 'text']);
  });

  it('breaks the group when a message sits between two members', () => {
    const items = [
      toolCall('toolu_01', {}, { containerId: 'dmsg_1', groupId: 'g1' }),
      message('msg_1', 'interlude', { containerId: 'dmsg_1' }),
      toolCall('toolu_02', {}, { containerId: 'dmsg_1', groupId: 'g1' }),
    ];

    expect(contentOf(items).map((c) => c.type)).toEqual(['tool_group', 'text', 'tool_group']);
  });

  it('starts a new group when the groupId changes', () => {
    const items = [
      toolCall('toolu_01', {}, { containerId: 'dmsg_1', groupId: 'g1' }),
      toolCall('toolu_02', {}, { containerId: 'dmsg_1', groupId: 'g2' }),
    ];

    const groups = contentOf(items) as Array<{ type: string; calls: Array<{ id: string }> }>;

    expect(groups.map((g) => g.calls.map((c) => c.id))).toEqual([['toolu_01'], ['toolu_02']]);
  });

  it('leaves an ungrouped tool call as a bare tool_call node', () => {
    expect(contentOf([toolCall('toolu_01', {}, { containerId: 'dmsg_1' })])[0]!.type).toBe('tool_call');
  });
});

describe('task groups', () => {
  it('hangs a subagent’s children off its Task launch', () => {
    const items = [
      toolCall(
        'toolu_task',
        { title: 'Task', toolKind: 'think', rawInput: { description: 'review' }, content: [textResult('agent done')] },
        { containerId: 'dmsg_1', subagent: true },
      ),
      message('toolu_task-message', 'inner note', { parentToolCallId: 'toolu_task' }),
      toolCall('toolu_child', { title: 'Grep' }, { parentToolCallId: 'toolu_task' }),
    ];

    expect(contentOf(items)).toEqual([
      {
        type: 'task_group',
        agentId: 'toolu_task',
        taskArgs: { description: 'review' },
        calls: [
          {
            type: 'text',
            text: 'inner note',
            segment: {
              itemId: 'toolu_task-message',
              key: '["toolu_task-message",0]',
              origin: 'live',
              streaming: false,
            },
          },
          {
            type: 'tool_call',
            id: 'toolu_child',
            name: 'Grep',
            input: { command: 'ls' },
            category: 'default',
            result: undefined,
            compact: { status: 'completed' },
          },
        ],
        result: { content: 'agent done', isError: false },
        compact: { status: 'completed' },
      },
    ]);
  });

  it('renders a task group with no children as an empty call list', () => {
    const items = [toolCall('toolu_task', { title: 'Task', content: [] }, { containerId: 'dmsg_1', subagent: true })];

    expect(contentOf(items)[0]).toMatchObject({ type: 'task_group', agentId: 'toolu_task', calls: [] });
  });

  it('nests a task group inside another subagent’s calls', () => {
    const items = [
      toolCall('toolu_outer', { title: 'Task' }, { containerId: 'dmsg_1', subagent: true }),
      toolCall('toolu_inner', { title: 'Task' }, { parentToolCallId: 'toolu_outer', subagent: true }),
      message('toolu_inner-message', 'deep note', { parentToolCallId: 'toolu_inner' }),
    ];

    const outer = contentOf(items)[0] as {
      type: string;
      calls: Array<{ type: string; agentId?: string; calls?: unknown[] }>;
    };

    expect(outer.type).toBe('task_group');
    expect(outer.calls).toEqual([
      {
        type: 'task_group',
        agentId: 'toolu_inner',
        taskArgs: { command: 'ls' },
        calls: [
          {
            type: 'text',
            text: 'deep note',
            segment: {
              itemId: 'toolu_inner-message',
              key: '["toolu_inner-message",0]',
              origin: 'live',
              streaming: false,
            },
          },
        ],
        result: undefined,
        compact: { status: 'completed' },
      },
    ]);
  });

  it('groups a subagent’s children by their own groupId', () => {
    const items = [
      toolCall('toolu_task', { title: 'Task' }, { containerId: 'dmsg_1', subagent: true }),
      toolCall('toolu_a', {}, { parentToolCallId: 'toolu_task', groupId: 'g1' }),
      toolCall('toolu_b', {}, { parentToolCallId: 'toolu_task', groupId: 'g1' }),
    ];

    const outer = contentOf(items)[0] as { calls: Array<{ type: string; calls: Array<{ id: string }> }> };

    expect(outer.calls).toHaveLength(1);
    expect(outer.calls[0]!.type).toBe('tool_group');
    expect(outer.calls[0]!.calls.map((c) => c.id)).toEqual(['toolu_a', 'toolu_b']);
  });
});

describe('tool result images', () => {
  const REF = '/api/chats/chat_1/tool-result/toolu_01/images/0?v=0123456789abcdef';
  const inline = { type: 'content' as const, content: { type: 'image' as const, mimeType: 'image/png', data: 'AAAA' } };
  const reference = (uri = REF) => ({
    type: 'content' as const,
    content: { type: 'image' as const, mimeType: 'image/png', data: '', uri },
  });
  const project = (items: AccumulatedItem[], lazyToolImages?: boolean) =>
    projectDisplayMessages({
      chatId: 'chat_1',
      items,
      queued: [],
      firstSeenAt: () => FIRST_SEEN,
      ...(lazyToolImages === undefined ? {} : { lazyToolImages }),
    })[0]!.content;
  const resultOf = (content: ReturnType<typeof project>) => (content[0] as { result?: unknown }).result;

  it('keeps inline pixels in order next to the text, with or without deferred images', () => {
    const item = toolCall('toolu_01', { content: [textResult('a screenshot'), inline] });
    for (const lazy of [undefined, false, true]) {
      expect(resultOf(project([item], lazy))).toEqual({
        content: 'a screenshot',
        isError: false,
        images: [{ mediaType: 'image/png', data: 'AAAA' }],
      });
    }
  });

  it('projects a reference as an empty-pixel image carrying its uri once the daemon advertised deferred images', () => {
    const item = toolCall('toolu_01', { content: [textResult('shot'), reference(), inline] });
    expect(resultOf(project([item], true))).toEqual({
      content: 'shot',
      isError: false,
      images: [
        { mediaType: 'image/png', data: '', uri: REF },
        { mediaType: 'image/png', data: 'AAAA' },
      ],
    });
  });

  it('drops a reference from a daemon that did not advertise deferred images instead of fetching it', () => {
    const item = toolCall('toolu_01', { content: [reference(), inline] });
    for (const lazy of [undefined, false]) {
      expect(resultOf(project([item], lazy))).toEqual({
        content: '',
        isError: false,
        images: [{ mediaType: 'image/png', data: 'AAAA' }],
      });
    }
  });

  it('adds no images field to a text-only result', () => {
    expect(resultOf(project([toolCall('toolu_01', { content: [textResult('x')] })], true))).toEqual({
      content: 'x',
      isError: false,
    });
  });

  it('carries a nested subagent tool image to the call it belongs to', () => {
    const task = toolCall('task_1', { title: 'Task' }, { subagent: true });
    const child = toolCall('toolu_02', { title: 'Read', content: [reference()] }, { parentToolCallId: 'task_1' });
    const [group] = project([task, child], true) as Array<{ calls: Array<{ result?: unknown }> }>;
    expect(group!.calls[0]!.result).toEqual({
      content: '',
      isError: false,
      images: [{ mediaType: 'image/png', data: '', uri: REF }],
    });
  });
});
