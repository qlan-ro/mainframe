/**
 * The mobile contract: the message the daemon receives is the same text
 * whichever field typed it. Each draft goes through the real `Composer`,
 * `ComposerTriggers` and send path in both modes, and both must append the same
 * message, character for character. The chip field must also have shown the
 * expected chips, or the comparison proves nothing.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Harness } from './composer-field-harness';
import { act, render, screen, waitFor } from '@testing-library/react';
import type { AppendMessage, AssistantRuntime } from '@assistant-ui/react';
import { useComposerSegments } from '../segments/segment-store';
import type { Composition } from '../segments/segment-model';
import { useSessionReferences } from '../sessions/session-reference-store';
import { chipsIn, findField, pressKey, setFieldMode, typeInto, type FieldMode } from './composer-field-driver';

type Write = (field: HTMLElement, runtime: AssistantRuntime) => Promise<void> | void;

const typed =
  (text: string): Write =>
  (field) =>
    typeInto(field, text);

/** Puts `text` in the composer from outside the field, as a thread switch or a restored message does. */
const restored =
  (text: string): Write =>
  (_field, runtime) =>
    act(() => runtime.thread.composer.setText(text));

async function pick(field: HTMLElement, query: string) {
  typeInto(field, query);
  await screen.findByTestId('composer-trigger-popover');
  pressKey(field, 'Enter');
}

const picked: Write = async (field) => {
  await pick(field, '/rev');
  typeInto(field, 'look at ');
  await pick(field, '@Fix');
  typeInto(field, 'and @src/app.ts now');
};

const withAttachment: Write = async (field, runtime) => {
  await act(() => runtime.thread.composer.addAttachment(new File(['hi'], 'note.txt', { type: 'text/plain' })));
  typeInto(field, 'see @note.txt ');
};

/** Writes the draft in one mode, sends it, and returns what was sent plus the chips the field showed. */
async function send(mode: FieldMode, write: Write, segments: Composition) {
  setFieldMode(mode);
  useSessionReferences.setState({ byThread: {} });
  useComposerSegments.setState({ byThread: { 'thread-1': segments } });
  const onNew = vi.fn();
  let runtime: AssistantRuntime | null = null;
  const { unmount, container } = render(<Harness onNew={onNew} onRuntime={(r) => (runtime = r)} />);
  const field = await findField();
  await waitFor(() => expect(runtime).not.toBeNull());

  await write(field, runtime!);
  await waitFor(() => expect(screen.queryByTestId('composer-trigger-popover')).toBeNull());
  const chips = chipsIn(container);
  pressKey(field, 'Enter');

  await waitFor(() => expect(onNew).toHaveBeenCalledTimes(1));
  const message = onNew.mock.calls[0]![0] as AppendMessage;
  unmount();
  const [part] = message.content;
  return {
    text: part?.type === 'text' ? part.text : '',
    chips,
    attachments: (message.attachments ?? []).map(({ name, contentType }) => ({ name, contentType })),
  };
}

const PICKED_TEXT = [
  'Referenced session @session[Fix login bug]: /transcripts/chat-9.jsonl',
  '',
  '> the old line',
  '',
  'compare with @lib/old.ts',
  '',
  '/review look at @session[Fix login bug] and @src/app.ts now',
].join('\n');
const COMMITTED = {
  committed: [{ id: 's1', quote: 'the old line', text: 'compare with @lib/old.ts' }],
  liveQuote: null,
};
const LIVE_QUOTE = { committed: [], liveQuote: { id: 'q', text: 'the new line' } };
const MULTI_LINE = '/review first\nsee @a.ts\nlast';
const SECOND_LINE = 'hi\n/review now';
const EMOJI = '🚀 naïve 你好 @src/a.ts 👍🏽 done';
const NOTE = [{ name: 'note.txt', contentType: 'text/plain' }];

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});
afterEach(() => setFieldMode('textarea'));

it.each<{ name: string; write: Write; segments?: Composition; text: string; chips: string[]; files?: typeof NOTE }>([
  {
    name: 'a committed quote, a / pick, a session pick and a typed path',
    write: picked,
    segments: COMMITTED,
    text: PICKED_TEXT,
    chips: ['@lib/old.ts', '/review', '@Fix login bug', '@src/app.ts'],
  },
  {
    name: 'a live quote',
    write: typed('why @src/a.ts here'),
    segments: LIVE_QUOTE,
    text: '> the new line\n\nwhy @src/a.ts here',
    chips: ['@src/a.ts'],
  },
  {
    name: 'a quoted path with spaces',
    write: typed('open @"my dir/a b.ts" now'),
    text: 'open @"my dir/a b.ts" now',
    chips: ['@"my dir/a b.ts"'],
  },
  { name: 'several lines, typed', write: typed(MULTI_LINE), text: MULTI_LINE, chips: ['/review', '@a.ts'] },
  { name: 'several lines, restored', write: restored(MULTI_LINE), text: MULTI_LINE, chips: ['/review', '@a.ts'] },
  { name: 'a /command on line 2, typed', write: typed(SECOND_LINE), text: SECOND_LINE, chips: [] },
  { name: 'a /command on line 2, restored', write: restored(SECOND_LINE), text: SECOND_LINE, chips: [] },
  { name: 'emoji and multi-byte text around a token', write: typed(EMOJI), text: EMOJI, chips: ['@src/a.ts'] },
  { name: 'an attachment', write: withAttachment, text: 'see @note.txt', chips: ['@note.txt'], files: NOTE },
])('sends the same text from both fields: $name', async ({ write, segments, text, chips, files = [] }) => {
  const composition = segments ?? { committed: [], liveQuote: null };
  expect(await send('textarea', write, composition)).toEqual({ text, chips: [], attachments: files });
  expect(await send('chips', write, composition)).toEqual({ text, chips, attachments: files });
});
