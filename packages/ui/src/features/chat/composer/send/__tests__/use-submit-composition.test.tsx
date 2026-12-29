/** The one submit path: what makes a draft sendable, the body it becomes, and what is left of it after. */
import { outboxMetadata, useOutbox } from '@/features/chat/outbox/outbox';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const THREAD_ID = 'thread-1';
const RUN_CONFIG = { custom: { effort: 'high' } };

const { composer, append, reset } = vi.hoisted(() => ({
  composer: { text: '', attachments: [] as unknown[], runConfig: null as unknown },
  append: vi.fn(),
  reset: vi.fn(),
}));
vi.mock('@assistant-ui/react', () => ({
  useAui: () => {
    const getState = () => ({ ...composer });
    return { thread: { append }, composer: { __internal_getRuntime: () => ({ getState }), getState, reset } };
  },
  useAuiState: (select: (state: unknown) => unknown) => select({ threadListItem: { id: THREAD_ID }, composer }),
}));

import { setDraftConfig, clearDraftConfig } from '@/features/sessions/runtime/draft-config';
import { useHasDraft, useSendBlock, useSubmitComposition } from '../use-submit-composition';
import { useSessionReferences } from '../../sessions/session-reference-store';
import { draftItemsOf, useDraftContent, type NewDraftItem } from '../../draft-content/draft-content-store';

const CAPTURE: NewDraftItem = {
  kind: 'capture',
  type: 'element',
  imageDataUrl: 'data:image/png;base64,AA',
  selector: '.btn',
  note: 'wide',
};
const CODE: NewDraftItem = {
  kind: 'code',
  filePath: 'a.ts',
  startLine: 1,
  endLine: 1,
  lineContent: 'see @Quota',
  note: 'why',
};
/** As a picked file sits in the composer: read, and waiting for the send. */
const FILE = {
  id: 'file',
  type: 'document',
  name: 'notes.txt',
  contentType: 'text/plain',
  content: [{ type: 'text', text: 'data:text/plain;base64,aGk=' }],
  status: { type: 'requires-action', reason: 'composer-send' },
};

const clearComposer = () => Object.assign(composer, { text: '', attachments: [], runConfig: null });
const quote = (text: string, note = ''): NewDraftItem => ({ kind: 'quote', quote: text, note });
const refer = (label: string, path: string) => useSessionReferences.getState().record(THREAD_ID, label, path);
const addItem = (item: NewDraftItem) => useDraftContent.getState().add(THREAD_ID, [item]);
const submit = () => {
  const { result } = renderHook(() => useSubmitComposition());
  act(() => result.current());
};
const sent = () => append.mock.calls[0]![0] as { content: { text: string }[]; attachments: { id: string }[] };

beforeEach(() => {
  vi.resetAllMocks();
  reset.mockImplementation(clearComposer);
  clearComposer();
  composer.runConfig = RUN_CONFIG;
  useSessionReferences.setState({ byThread: {} });
  useDraftContent.setState({ byThread: {} });
});

it('sends the draft whole, as it was before the reset, and leaves nothing of it', () => {
  addItem(quote('Q1'));
  refer('Foo', '/tmp/foo.jsonl');
  composer.text = 'hello @Foo';
  composer.attachments = [FILE];
  submit();

  expect(append).toHaveBeenCalledExactlyOnceWith({
    role: 'user',
    content: [
      { type: 'text', text: 'Referenced session @session[Foo]: /tmp/foo.jsonl\n\n> Q1\n\nhello @session[Foo]' },
    ],
    attachments: [{ ...FILE, status: { type: 'complete' } }],
    runConfig: RUN_CONFIG,
    metadata: outboxMetadata(useOutbox.getState().records.slice(-1)[0]!.id),
  });
  expect(reset).toHaveBeenCalledOnce();
  expect(draftItemsOf(THREAD_ID)).toEqual([]);
  expect(useSessionReferences.getState().byThread[THREAD_ID]).toEqual({});
});

// body null: Send is idle and submit() sends nothing. present false: the slot may show Stop.
it.each<[string, () => void, string | null, boolean]>([
  ['nothing', () => {}, null, false],
  ['only the record of a deleted reference', () => refer('Foo', '/tmp/foo.jsonl'), null, false],
  ['only spaces', () => (composer.text = '  '), null, true],
  ['text', () => (composer.text = 'typed'), 'typed', true],
  ['a quote', () => addItem(quote('Q1')), '> Q1', true],
  ['a quote with a note', () => addItem(quote('Q1', 'prose')), '> Q1\n\nprose', true],
  ['a file', () => (composer.attachments = [FILE]), '', true],
  ['a capture', () => addItem(CAPTURE), expect.stringContaining('`element1`'), true],
  ['a code annotation', () => addItem(CODE), expect.stringContaining('File: `a.ts`'), true],
  ['a running upload', () => Object.assign(composer, { text: 'typed', attachments: [upload('running')] }), null, true],
  [
    'a failed upload',
    () => Object.assign(composer, { text: 'typed', attachments: [upload('incomplete')] }),
    null,
    true,
  ],
  ['a running upload alone', () => (composer.attachments = [upload('running')]), null, true],
  ['a failed upload alone', () => (composer.attachments = [upload('incomplete')]), null, true],
])('a draft with %s: Send, submit() and the Stop slot agree', (_name, arrange, body, present) => {
  arrange();
  expect(renderHook(() => [useSendBlock() === undefined, useHasDraft()]).result.current).toEqual([
    body !== null,
    present,
  ]);
  submit();
  expect(append.mock.calls.map(([message]) => message.content[0].text)).toEqual(body === null ? [] : [body]);
  expect(reset).toHaveBeenCalledTimes(body === null ? 0 : 1);
});

function upload(type: string) {
  return { ...FILE, status: { type } };
}

describe('the body', () => {
  const image = (id: string) => ({ ...FILE, id, type: 'image', name: 'image.png' });
  const noteOn = (id: string, name: string, note: string) =>
    useDraftContent.getState().noteOn(THREAD_ID, { on: 'file', id, name }, note);

  it('puts each quote over its note, before the message', () => {
    addItem(quote('quote A', 'first'));
    addItem(quote('quote B\nline two'));
    composer.text = 'why';
    submit();
    expect(sent().content[0]!.text).toBe('> quote A\n\nfirst\n\n> quote B\n> line two\n\nwhy');
  });

  it('names the file of each note, and tells two pasted pictures apart', () => {
    addItem(CAPTURE);
    composer.attachments = [image('a'), FILE, image('b')];
    noteOn('b', 'image.png', 'after');
    noteOn('file', 'notes.txt', 'line one\nline two');
    composer.text = 'compare';
    submit();
    expect(sent().content[0]!.text).toMatch(
      /compare\n\n\*\*Notes\*\*\n\n- `image\.png` \(picture 3 of 3\): after\n- `notes\.txt`: line one\n {2}line two$/,
    );
  });

  const FOO = 'Referenced session @session[Foo bar]: /tmp/foo.jsonl';
  const BAZ = 'Referenced session @session[Baz]: /tmp/baz.jsonl';
  it.each([
    ['names the path of a picked session', 'look at @Foo bar now', `${FOO}\n\nlook at @session[Foo bar] now`],
    ['names it once', '@session[Foo bar], @session[Foo bar]', `${FOO}\n\n@session[Foo bar], @session[Foo bar]`],
    ['names each session', '@session[Foo bar] or @Baz', `${FOO}\n${BAZ}\n\n@session[Foo bar] or @session[Baz]`],
    ['leaves a mention of no recorded session', 'ask @Somebody else', 'ask @Somebody else'],
    ['leaves a hand-typed token', 'see @session[Nonexistent] please', 'see @session[Nonexistent] please'],
    ['keeps a command on line 1', '/review @Foo bar', `/review @session[Foo bar]\n\n${FOO}`],
    ['keeps what follows a command', '/review @Foo bar\nand this', `/review @session[Foo bar]\n\n${FOO}\nand this`],
  ])('%s', (_name, text, body) => {
    refer('Foo bar', '/tmp/foo.jsonl');
    refer('Baz', '/tmp/baz.jsonl');
    composer.text = text;
    submit();
    expect(sent().content[0]!.text).toBe(body);
  });

  it('does not read an annotation’s code as a session mention, while the text’s mentions still are', () => {
    refer('Quota', '/x/quota.jsonl');
    addItem(CODE);
    composer.text = 'Like @Quota';
    submit();
    const { text } = sent().content[0]!;
    expect(text.startsWith('Referenced session @session[Quota]: /x/quota.jsonl')).toBe(true);
    expect(text).toContain('Like @session[Quota]');
    expect(text).toContain('see @Quota');
  });
});

it('sends captures ahead of the files, and keeps the draft whole until they are in', () => {
  addItem(CAPTURE);
  const [capture] = draftItemsOf(THREAD_ID);
  composer.text = 'Fix it';
  composer.attachments = [FILE];
  submit();
  expect(sent().attachments.map((a) => a.id)).toEqual([capture!.id, 'file']);
  expect(sent().content[0]!.text).toContain('> - `element1` — selector `.btn` — "wide"\n\nFix it');
  expect(draftItemsOf(THREAD_ID)).toEqual([]);

  expect(useOutbox.getState().records.slice(-1)[0]?.draft).toMatchObject({ text: 'Fix it', items: [capture] });
});

it.each<[string, string, unknown[], string | undefined]>([
  ['an empty box', '', [], 'Write a message first'],
  ['a file still being read, even beside text', 'typed', [upload('running')], 'Wait until the file is read'],
  ['a file that failed', 'typed', [upload('incomplete')], 'Remove the file that couldn’t be read'],
  ['a draft that can go', 'typed', [], undefined],
])('names what is missing for %s', (_name, text, attachments, reason) => {
  Object.assign(composer, { text, attachments });
  expect(renderHook(() => useSendBlock()).result.current).toBe(reason);
});

it('never sends a project knowledge command with a private file or drops the draft', () => {
  composer.text = 'Save to project knowledge: Use navy.';
  composer.attachments = [FILE];
  submit();
  expect(append).not.toHaveBeenCalled();
  expect(composer.text).toBe('Save to project knowledge: Use navy.');
  expect(composer.attachments).toEqual([FILE]);
});

it('sends an attached task with the typed draft once and retains its full description', () => {
  const prompt = 'Work on task #3: Clock\nHandle daylight saving time.';
  setDraftConfig(THREAD_ID, {
    projectId: 'project',
    adapterId: 'claude',
    taskKey: 'todo:t3',
    task: { title: 'Clock', prompt },
  });
  try {
    expect(renderHook(() => useSendBlock()).result.current).toBeUndefined();
    composer.text = 'Keep the existing tests';
    submit();
    submit();
    expect(append).toHaveBeenCalledOnce();
    expect(sent().content[0]?.text).toBe(
      'Keep the existing tests\n\nWork on task #3: Clock\nHandle daylight saving time.',
    );
  } finally {
    act(() => clearDraftConfig(THREAD_ID));
  }
});
