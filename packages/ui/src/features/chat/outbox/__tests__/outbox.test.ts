// @vitest-environment jsdom
/** Whose a record is, how long it is kept, and what of it reaches the disk. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DaemonTarget } from '@qlan-ro/mainframe-types';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { forgetWorkers } from '@/lib/unsent-shelf';
import { PREFIX, readAll } from '../disk';
import { add, restartOutbox as openOutbox } from '@/features/chat/outbox/__tests__/outbox-kit';
import { change, closeDrafts, getRecord, purgeChat, recordsOf, reopenDrafts, useOutbox } from '../outbox';
import { onDisk, resetOutbox } from './outbox-kit';

const LOCAL = getActiveDaemon();
const REMOTE: DaemonTarget = { ...LOCAL, id: 'remote-1', kind: 'remote' };
const draftOf = (text: string) => ({ text, items: [], attachments: [], references: {} });
const keep = (chat: string, text = 'x') =>
  add({ chat, draft: draftOf(text), state: 'failed', temporary: false, message: { text } });
const owners = () => useOutbox.getState().records.map(({ chat }) => chat);

beforeEach(() => resetOutbox());
afterEach(() => {
  setActiveDaemon(LOCAL);
  vi.restoreAllMocks();
});

it('does not answer for, or drop, another worker’s record of the same chat id', () => {
  const id = keep('chat-1');
  setActiveDaemon(REMOTE);
  expect(recordsOf('chat-1')).toEqual([]);
  purgeChat('chat-1');
  setActiveDaemon(LOCAL);
  expect(recordsOf('chat-1').map((record) => record.id)).toEqual([id]);
  purgeChat('chat-1');
  expect(owners()).toEqual([]);
  expect(onDisk()).toBe('');
});

it('keeps a draft’s records off the next draft of another worker, for the next one of its own', () => {
  keep('__LOCALID_1');
  keep('chat-1');
  closeDrafts();
  setActiveDaemon(REMOTE);
  reopenDrafts('__LOCALID_2');
  expect(recordsOf('__LOCALID_2')).toEqual([]);
  setActiveDaemon(LOCAL);
  expect(recordsOf('__LOCALID_1')).toEqual([]);
  expect(recordsOf('chat-1')).toHaveLength(1);
  reopenDrafts('__LOCALID_3');
  expect(recordsOf('__LOCALID_3')).toHaveLength(1);
});

it('forgets a removed worker’s messages, on disk too', () => {
  keep('chat-1', 'stays');
  setActiveDaemon(REMOTE);
  keep('chat-1', 'goes');
  forgetWorkers((id) => id === REMOTE.id);
  expect(useOutbox.getState().records.map(({ message }) => message?.text)).toEqual(['stays']);
  expect(onDisk()).not.toContain('goes');
});

it('writes the words and the file ids, and never file bytes, pictures or a referenced file’s text', () => {
  const from = { title: 'Why refunds show up late', place: { chatId: 'chat-2' } };
  const id = add({
    chat: 'chat-1',
    temporary: false,
    state: 'failed',
    draft: {
      ...draftOf('the words'),
      items: [
        { kind: 'capture', id: 'c', type: 'element', selector: '#a', imageDataUrl: 'PICTURE', note: 'the note' },
        { kind: 'quote', id: 'q', quote: 'A day late.', note: '', from },
      ],
      attachments: [{ id: 'f', name: 'plan.txt', file: new File(['BYTES'], 'plan.txt'), content: 'BYTES' } as never],
    },
    message: {
      text: 'the words',
      attachments: [{ name: 'plan.txt', mediaType: 'text/plain', data: 'BYTES' }],
      sendMeta: { turnContext: { fileReference: { name: 'secrets.env', text: 'BYTES' } } },
    },
  });
  expect(onDisk()).toContain('the words');
  expect(onDisk()).toContain('the note');
  expect(onDisk()).not.toMatch(/BYTES|PICTURE/);
  expect(readAll()).toMatchObject([
    { id, lost: ['plan.txt', 'secrets.env'], draft: { items: [{ id: 'c' }, { quote: 'A day late.', from }] } },
  ]);
  change(id, ['failed'], ({ message }) => ({ message: { ...message!, attachmentIds: ['up-1'], sendMeta: undefined } }));
  expect(readAll()[0]).toMatchObject({ message: { attachmentIds: ['up-1'] } });
  expect(readAll()[0]!.lost).toBeUndefined();
});

it.each([undefined, true])('writes nothing while the chat’s privacy is %s', (temporary) => {
  const id = add({ chat: 'chat-1', temporary, message: { text: 'private words' } });
  expect(onDisk()).toBe('');
  change(id, ['sending'], () => ({ state: 'failed' }));
  expect(onDisk()).toBe('');
  expect(getRecord(id)?.message?.text).toBe('private words');
});

it('drops what is older than 90 days at start and says how many', async () => {
  const day = 24 * 60 * 60 * 1000;
  for (const [text, age] of Object.entries({ old: 91, recent: 89 }))
    add({ chat: 'c', at: Date.now() - age * day, state: 'failed', temporary: false, message: { text } });
  expect(await openOutbox()).toBe(1);
  expect(recordsOf('c').map(({ message }) => message?.text)).toEqual(['recent']);
  expect(onDisk()).not.toContain('old');
});

it('takes over what the version before held, in its state and under its key', async () => {
  const row = (id: string, second: number, over: object = {}) => ({
    ...{
      messageId: id,
      content: `text ${id}`,
      timestamp: `2026-12-20T10:00:0${second}.000Z`,
      daemon: LOCAL.id,
      ...over,
    },
  });
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-26') });
  const rows = [
    row('stopped', 1, { attachmentIds: ['a1'] }),
    row('refused', 2, { refused: 'the session is not running.' }),
    row('cut-off', 3, { claim: { by: 'w', press: 'p', at: 1, started: true }, idempotencyKey: 'key-3' }),
  ];
  localStorage.setItem('mf:held-queue', JSON.stringify({ state: { byChat: { c: rows } }, version: 1 }));
  await openOutbox();
  vi.useRealTimers();
  expect(recordsOf('c')).toMatchObject([
    { id: 'stopped', state: 'returned', message: { text: 'text stopped', attachmentIds: ['a1'] } },
    { id: 'refused', state: 'failed', reason: 'the session is not running.' },
    { id: 'cut-off', state: 'uncertain', key: 'key-3' },
  ]);
  expect(localStorage.getItem('mf:held-queue')).toBeNull();
});

it('keeps a message past the size limit in memory, says it is not saved, and evicts nothing for it', () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  keep('c', 'first');
  const big = keep('c', 'x'.repeat(1_100_000));
  expect(getRecord(big)).toMatchObject({ unsaved: true, message: { text: expect.stringMatching(/^x+$/) } });
  expect(readAll().map(({ message }) => message?.text)).toEqual(['first']);
  change(big, ['failed'], () => ({ message: { text: 'shorter' }, draft: undefined }));
  expect(getRecord(big)?.unsaved).toBeUndefined();
  expect(onDisk()).toContain('shorter');
});

it('keeps a message that could not be saved when another window writes', () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const write = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  const id = keep('c', 'only here');
  write.mockRestore();
  window.dispatchEvent(new StorageEvent('storage', { key: `${PREFIX}other`, newValue: null }));
  window.dispatchEvent(new StorageEvent('storage', { key: PREFIX + id, newValue: null }));
  expect(getRecord(id)).toMatchObject({ unsaved: true, message: { text: 'only here' } });
});

const noteOn = (source: string, id = source.slice(0, 1)) => ({
  ...{
    kind: 'code' as const,
    id,
    filePath: `src/${id}.ts`,
    startLine: 3,
    endLine: 4,
    lineContent: 'x',
    note: `on ${id}`,
  },
  anchor: { source, startLine: 1, endLine: 2 },
});
const comment = (chat: string, ...items: ReturnType<typeof noteOn>[]) =>
  add({ chat, draft: { ...draftOf(''), items }, state: 'failed', temporary: false, message: { text: 'sent' } });
const readBack = (id: string) => readAll().find((record) => record.id === id)!.draft!.items;

it('finds the lines of comments again after a restart, and stores a commented file once', () => {
  const file = 'a'.repeat(1000);
  const items = [noteOn(file), noteOn(file, 'second'), noteOn('b')];
  expect(readBack(comment('c', ...items))).toEqual(items);
  expect(onDisk().split(file)).toHaveLength(2);
});

it('keeps only the line numbers of comments on files of over 1,000,000 characters', () => {
  const [large, small] = [noteOn('a'.repeat(1_000_001)), noteOn('b')];
  const id = comment('c', large, small);
  expect(readBack(id)).toEqual([{ ...large, anchor: undefined }, small]);
  expect(getRecord(id)?.draft?.items).toEqual([large, small]);
});

it('never leaves a message unsaved for the text of commented files', () => {
  const [first, second] = ['a', 'b'].map((letter) => noteOn(letter.repeat(900_000)));
  comment('c', first!);
  const id = comment('c', second!);
  const long = keep('c', 'x'.repeat(400_000));
  expect(readBack(id)).toEqual([{ ...second, anchor: undefined }]);
  expect(recordsOf('c').some(({ unsaved }) => unsaved)).toBe(false);
  expect(readAll().map((record) => record.id)).toContain(long);
});

it('saves the message without the commented files when the storage has no room for them', () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const real = localStorage.setItem.bind(localStorage);
  vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
    if (value.length > 5000) throw new DOMException('full', 'QuotaExceededError');
    real(key, value);
  });
  const note = noteOn('a'.repeat(9000));
  const id = comment('c', note);
  expect(getRecord(id)?.unsaved).toBeUndefined();
  expect(readBack(id)).toEqual([{ ...note, anchor: undefined }]);
});

it('never reimports a removed row if the next legacy write failed', async () => {
  const rows = ['one', 'two'].map((messageId) => ({
    messageId,
    content: messageId,
    timestamp: new Date().toISOString(),
  }));
  localStorage.setItem('mf:held-queue', JSON.stringify({ state: { byChat: { c: rows } } }));
  const set = localStorage.setItem.bind(localStorage);
  const fail = vi.spyOn(localStorage, 'setItem').mockImplementation((k, v) => {
    if (k === PREFIX + 'two') throw new Error('full');
    set(k, v);
  });
  await openOutbox();
  const second = getRecord('two');
  const { drop } = await import('../outbox');
  drop('one');
  fail.mockRestore();
  await openOutbox();
  expect(recordsOf('c').map((r) => r.message?.text)).toEqual(['two']);
  expect(second).toMatchObject({ unsaved: true });
});

it.each([true, false])('keeps the assigned chat when a reserved draft finishes (commit %s)', async (commit) => {
  const { reserve, moveDraft } = await import('../outbox');
  const id = keep('__LOCALID_1');
  const act = reserve(id, ['failed'])!;
  moveDraft('__LOCALID_1', 'created');
  if (commit) act.finish({ state: 'placed' });
  else act.release();
  expect(recordsOf('created')).toMatchObject([{ id }]);
  expect(readAll()).toMatchObject([{ chat: 'created', id }]);
});

it.each(['sent', 'removed'] as const)('restores a changed draft on restart after %s during a move', async (answer) => {
  add({ chat: 'one', state: 'placed', changed: true, draft: draftOf('edited'), temporary: false, answer });
  await openOutbox();
  expect(recordsOf('one')).toMatchObject([{ state: 'returned', draft: { text: 'edited' } }]);
});
