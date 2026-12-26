// @vitest-environment jsdom
/** A phone's Send on held rows sends exactly the batch it showed, or nothing when that batch changed. */
import { change, drop } from '@/features/chat/outbox/outbox';
import { heldRows, hold as holdIn, resetOutbox } from '@/features/chat/outbox/__tests__/outbox-kit';
import { beforeEach, expect, it, vi } from 'vitest';
import { sendHeldMessages } from '../chat-actions';
import { CHAT, makeHost, ref } from './chat-action-kit';

const rows = () => heldRows(CHAT);
const hold = (id: string, second: number, options?: { unconfirmed?: boolean; attachmentIds?: string[] }) =>
  holdIn(CHAT, ref(id, second, { attachmentIds: options?.attachmentIds }), { unconfirmed: options?.unconfirmed });
const shown = (id: string, extra: { unconfirmed?: boolean; attachmentIds?: string[] } = {}) => ({
  messageId: id,
  content: `text ${id}`,
  ...extra,
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  resetOutbox();
});

it('sends an unchanged batch exactly, in order, with its images', async () => {
  hold('a', 1);
  hold('b', 2, { attachmentIds: ['img'], unconfirmed: true });
  const rig = makeHost();

  const outcome = await sendHeldMessages(rig.host, 'a', [
    shown('a'),
    shown('b', { attachmentIds: ['img'], unconfirmed: true }),
  ]);

  expect(outcome).toBeUndefined();
  expect(rig.prompts()).toEqual([
    ['text a', {}],
    ['text b', { attachmentIds: ['img'] }],
  ]);
  expect(rows()).toEqual([]);
});

it.each<[string, () => void]>([
  // A is held; image B was uploading when Stop took it back into the held rows.
  ['a Stop recovered a stopped image behind it', () => hold('b', 2, { attachmentIds: ['img'] })],
  ['a later row that may have been sent joined it', () => hold('b', 2, { unconfirmed: true })],
  ['the shown row now may have been sent', () => change('a', ['returned'], () => ({ state: 'uncertain' }))],
  ['the shown row was edited', () => change('a', ['returned'], () => ({ message: { text: 'changed' } }))],
  ['the shown row was removed', () => drop('a')],
])('sends nothing and claims nothing when %s', async (_what, meanwhile) => {
  hold('a', 1);
  const rig = makeHost();
  meanwhile();
  const before = rows();

  expect(await sendHeldMessages(rig.host, 'a', [shown('a')])).toBe('changed');

  expect(rig.prompts()).toEqual([]);
  expect(rows()).toEqual(before);
});

it('reserves the rest of the phone batch before waiting for the first row', async () => {
  hold('a', 1);
  hold('b', 2);
  const rig = makeHost();
  const sending = sendHeldMessages(rig.host, 'a', [shown('a'), shown('b')]);
  drop('b');
  await sending;
  expect(rig.prompts()).toEqual([
    ['text a', {}],
    ['text b', {}],
  ]);
});

it('does not send a held row the transcript already shows as queued', async () => {
  hold('a', 1);
  hold('queued', 2);
  const rig = makeHost({ queued: [ref('queued', 2)] });

  expect(await sendHeldMessages(rig.host, 'a', [shown('a')])).toBeUndefined();

  expect(rig.prompts()).toEqual([['text a', {}]]);
  expect(rows().map(({ messageId }) => messageId)).toEqual(['queued']);
});
