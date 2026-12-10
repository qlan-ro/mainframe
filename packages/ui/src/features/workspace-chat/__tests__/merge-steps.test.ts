import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { expect, it } from 'vitest';
import { AcpItemAccumulator } from '@qlan-ro/mainframe-client-core/transcript/view-model/acp-item-accumulator';
import type { MainframeMessageMeta } from '@qlan-ro/mainframe-client-core/transcript/view-model/message-meta';
import { normalizeMessage } from '@/features/chat/view-model/aui-bridge';
import { TranscriptConverter } from '@/features/chat/view-model/convert-acp-item';
import { mergeSteps } from '../merge-steps';

const meta = (message: TranscriptMessage) => message.metadata.custom.mainframe as MainframeMessageMeta;

/** One copy of a sub-agent's steps, as the converter builds it: each part names its copy, and has a source and a stamp of it. */
function copyOf(copy: string, keys: string[], extra: Partial<MainframeMessageMeta> = {}): TranscriptMessage {
  const mainframe = {
    partKeys: keys,
    partSources: Object.fromEntries(keys.map((key, index) => [index, [{ sourceMessageId: `${copy} ${key}` }]])),
    partTurns: keys.map((key) => ({ id: `${copy} ${key}`, part: 0, role: 'work' })),
    ...extra,
  };
  return {
    id: 'item-1:transcript',
    role: 'assistant',
    content: keys.map((key) => ({ type: 'text', text: `${copy} ${key}` })),
    metadata: { custom: { mainframe } },
  } as unknown as TranscriptMessage;
}

it.each([
  ['adds what the stream has beyond the fetched copy', 'a b', 'b c d', ['old a', 'live b', 'live c', 'live d']],
  ['puts a part only the stream has after the one before it', 'a b', 'a c b', ['live a', 'live c', 'live b']],
  [
    'puts older stream steps before a fetch cut to the newest',
    'c d',
    'a b c d e',
    ['live a', 'live b', 'live c', 'live d', 'live e'],
  ],
  ['keeps the fetched steps between the shared ones', 'a b c', 'a c d', ['live a', 'old b', 'live c', 'live d']],
  ['puts the stream’s last when none is shared', 'a b', 'c d', ['old a', 'old b', 'live c', 'live d']],
])('%s, each with its source and its turn', (_, old, live, parts) => {
  const hidden = { hiddenPromptEvent: 'Checks finished' };
  const [merged, ...others] = mergeSteps([copyOf('old', old.split(' '))], [copyOf('live', live.split(' '), hidden)]);
  expect(others).toEqual([]);
  expect(merged!.content.map((part) => (part as { text: string }).text)).toEqual(parts);
  expect(meta(merged!)).toEqual({
    partKeys: parts.map((part) => part.split(' ')[1]),
    partSources: Object.fromEntries(parts.map((part, index) => [index, [{ sourceMessageId: part }]])),
    partTurns: parts.map((part) => ({ id: part, part: 0, role: 'work' })),
    ...hidden,
  });
});

it('keeps no table the joined parts do not fill, and takes the one copy there is to take', () => {
  const none = { partSources: undefined, partTurns: undefined };
  const bare = copyOf('old', ['a'], none);
  const [merged] = mergeSteps([bare], [copyOf('live', ['b'], none)]);
  expect(meta(merged!)).toEqual({ partKeys: ['a', 'b'] });
  const [sourced] = mergeSteps([bare], [copyOf('live', ['b'], { partTurns: undefined })]);
  expect(meta(sourced!).partSources).toEqual({ 1: [{ sourceMessageId: 'live b' }] });

  expect(mergeSteps([bare], [])).toEqual([bare]);
  expect(mergeSteps([], [bare])).toEqual([bare]);
  // Nothing to join the parts by.
  const unkeyed = copyOf('live', ['b'], { partKeys: undefined });
  expect(mergeSteps([bare], [unkeyed])[0]).toBe(unkeyed);
});

/** A copy as both are really built: through the converter. */
function converted(...children: object[]): TranscriptMessage {
  const item = (created: object, rest: object) => ({
    ...rest,
    _meta: { '_mainframe.dev': { created: true, ...created } },
  });
  const accumulator = new AcpItemAccumulator();
  accumulator.prepend([
    item({ subagent: true }, call('task')),
    ...children.map((child) => item({ parentToolCallId: 'task' }, child)),
  ] as never);
  const [top] = new TranscriptConverter().convert(accumulator.itemsInOrder, () => new Date(0)).map(normalizeMessage);
  const part = top!.content.find((p) => p.type === 'tool-call') as unknown as { messages: TranscriptMessage[] };
  return part.messages.find((m) => m.id === 'task:transcript')!;
}
const call = (toolCallId: string) => ({
  sessionUpdate: 'tool_call_update',
  toolCallId,
  title: toolCallId === 'task' ? 'Agent' : 'Read',
  status: 'completed',
  rawInput: {},
});
const said = (sessionUpdate: 'agent_thought' | 'agent_message', messageId: string, text: string) => ({
  sessionUpdate,
  messageId,
  content: [{ type: 'text', text }],
});

it('keeps the steps above the floor when either copy holds a blank thought or a whitespace-only text', () => {
  const thought = said('agent_thought', 'th0', '');
  const fetched = converted(call('s1'), thought, said('agent_message', 'm0', '  \n'), call('s2'));
  // The stream's newest thought has just started, empty.
  const writing = said('agent_thought', 'th1', 'now thinking');
  const live = converted(call('s2'), writing, call('s3'), said('agent_thought', 'th2', ''));
  const [merged] = mergeSteps([fetched], [live]);
  expect(meta(merged!).partKeys).toEqual(['s1#call', 's2#call', 'th1#thought', 's3#call']);
  expect(merged!.content.map(({ type }) => type)).toEqual(['tool-call', 'tool-call', 'reasoning', 'tool-call']);
});
