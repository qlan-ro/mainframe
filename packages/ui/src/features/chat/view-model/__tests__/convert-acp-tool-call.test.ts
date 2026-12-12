/** A tool call item → its part: lifecycle, timing and provider facts, and the result shapes the tool cards read. */
import { expect, it } from 'vitest';
import type { ToolCallContent } from '@qlan-ro/mainframe-types';
import {
  AcpItemAccumulator,
  type AccumulatedToolCallItem,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/acp-item-accumulator';
import { call, callPart, convert, image, meta, text } from './acp-items';

const output = (value: string, fields?: object): ToolCallContent => ({
  type: 'content',
  content: { ...text(value), ...(fields && { _meta: meta(fields) }) },
});
const partOf = (fields: object, extra: Partial<AccumulatedToolCallItem>) =>
  convert([call('call', fields, extra)])[0]!.content[0];

it.each<[AccumulatedToolCallItem['status'], ToolCallContent[], object]>([
  ['completed', [], { result: '' }],
  ['completed', [output('')], { result: '' }],
  ['failed', [], { result: '', isError: true }],
  ['failed', [output('')], { result: '', isError: true }],
  ['pending', [], { result: undefined }],
  ['in_progress', [], { result: undefined }],
  ['cancelled', [], { result: undefined }],
  [undefined, [], { result: undefined, providerMetadata: undefined }],
  ['pending', [output('done failed cancelled')], { result: 'done failed cancelled' }],
  ['in_progress', [output('done failed cancelled')], { result: 'done failed cancelled' }],
])('reads a %s call with output %j by its status alone', (status, content, expected) => {
  expect(partOf({}, { status, content })).toEqual({
    ...callPart('call'),
    providerMetadata: { mainframe: { acpStatus: status } },
    ...expected,
  });
});

const startedAt = 1790899200123;
const timing = { startedAt, completedAt: 1790899201456 };
const commandActions = [
  { type: 'read', command: 'cat a', name: 'a', path: 'a' },
  { type: 'search', command: 'rg x', query: null, path: null },
  { type: 'listFiles', command: 'ls', path: null },
  { type: 'unknown', command: 'custom' },
];
const codex = { commandActions, reportedDurationMs: 1234 };
const mainframe = { acpStatus: 'completed' };

it.each<[string, object, Partial<AccumulatedToolCallItem>, object]>([
  [
    'Codex actions and native timing beside its arguments and output',
    { commandExecution: codex, toolCallTiming: timing },
    { rawInput: { command: 'cat a' }, content: [output('file contents')] },
    { args: { command: 'cat a' }, result: 'file contents', timing, providerMetadata: { codex, mainframe } },
  ],
  [
    'a reported duration of zero',
    { commandExecution: { reportedDurationMs: 0 } },
    {},
    { providerMetadata: { codex: { reportedDurationMs: 0 }, mainframe } },
  ],
  [
    'no timing of its own when its stamp is malformed, whatever the message says',
    {
      toolCallTiming: { startedAt: 'bad' },
      timestamp: '2026-08-28T00:00:00.000Z',
      messageMeta: { turnDurationMs: 1234 },
    },
    {},
    {},
  ],
  ['a stand-in name until its title comes, never its ID', {}, { title: undefined }, { toolName: 'Unknown tool' }],
])('gives a call %s', (_name, fields, extra, expected) => {
  expect(partOf(fields, extra)).toEqual({ ...callPart('call'), ...expected });
});

const hunk = { oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ['-false', '+true'] };
const diff = { structuredPatch: [hunk], originalFile: 'false', modifiedFile: 'true' };
const changes = [{ operation: 'modify' as const, path: '/w/src/config.json' }];
const long = 'x'.repeat(40 * 1024);
const askUserQuestion = [{ question: 'Which DB?', answer: [long], choices: [], other: long }];
const truncated = { truncated: true, fullBytes: 145728 };

it.each<[string, ToolCallContent[], unknown]>([
  ['its text blocks, joined', [output('short '), output('output')], 'short output'],
  ['a truncated preview', [output('head…tail', truncated)], { content: 'head…tail', ...truncated }],
  ['the answers to its question', [output('Which?', { askUserQuestion })], { content: 'Which?', askUserQuestion }],
  [
    'whole answers beside a truncated preview',
    [output('Your…', { ...truncated, askUserQuestion })],
    { content: 'Your…', ...truncated, askUserQuestion },
  ],
  [
    'a structured patch',
    [output('Applied 1 edit'), { type: 'diff', changes, _meta: meta(diff) }],
    { content: 'Applied 1 edit', ...diff },
  ],
  ['only the text of a diff without its patch', [output('OK'), { type: 'diff', changes }], 'OK'],
  [
    'its images, in source order',
    [
      output('tmp/p1.png'),
      { type: 'content', content: image('b64-one') },
      { type: 'content', content: image('b64-two', 'image/jpeg') },
    ],
    {
      content: 'tmp/p1.png',
      images: [
        { mediaType: 'image/png', data: 'b64-one' },
        { mediaType: 'image/jpeg', data: 'b64-two' },
      ],
    },
  ],
])('gives %s as the result', (_name, content, result) => {
  expect(partOf({}, { content })).toEqual({ ...callPart('call'), result });
});

it('settles calls patched live, and patched again, as a fresh replay brings them', () => {
  const sessionUpdate = 'tool_call_update' as const;
  const stamped = (toolCallTiming: object, commandExecution?: object) =>
    meta({ created: true, containerId: 'container', toolCallTiming, ...(commandExecution && { commandExecution }) });
  const started = { sessionUpdate, title: 'Bash', status: 'in_progress' as const };
  const second = { ...started, toolCallId: 'b', _meta: stamped({ startedAt: startedAt + 200 }) };
  const settled = { status: 'completed' as const, content: [output('')] };

  const live = new AcpItemAccumulator({ strictCreation: true });
  live.apply({ ...started, toolCallId: 'a', _meta: stamped({ startedAt }, { commandActions }) });
  live.apply(second);
  expect(convert([...live.itemsInOrder])).toMatchObject([
    { content: [{ toolCallId: 'a', timing: { startedAt }, providerMetadata: { codex: { commandActions } } }, {}] },
  ]);
  for (const again of [false, true]) {
    live.setReplaying(again);
    live.apply({ sessionUpdate, toolCallId: 'a', ...settled });
    live.apply({ sessionUpdate, toolCallId: 'a', _meta: stamped(timing, codex) });
    live.apply({ sessionUpdate, toolCallId: 'b', status: 'in_progress' });
  }
  const replay = new AcpItemAccumulator({ strictCreation: true });
  replay.setReplaying(true);
  replay.apply({ ...started, toolCallId: 'a', ...settled, _meta: stamped(timing, codex) });
  replay.apply(second);

  const messages = convert([...live.itemsInOrder]);
  expect(messages).toEqual(convert([...replay.itemsInOrder]));
  expect(messages).toMatchObject([
    {
      id: 'container',
      content: [
        { toolCallId: 'a', result: '', timing, providerMetadata: { codex, mainframe } },
        {
          toolCallId: 'b',
          result: undefined,
          timing: { startedAt: startedAt + 200 },
          providerMetadata: { mainframe: { acpStatus: 'in_progress' } },
        },
      ],
    },
  ]);
});
