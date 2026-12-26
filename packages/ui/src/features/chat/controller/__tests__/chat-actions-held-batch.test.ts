// @vitest-environment jsdom
/** A phone's Send on held rows sends exactly the batch it showed, or nothing when that batch changed. */
import { change, drop, recordsOf } from '@/features/chat/outbox/outbox';
import { hold, resetOutbox } from '@/features/chat/outbox/__tests__/outbox-kit';
import { beforeEach, expect, it, vi } from 'vitest';
import { sendHeldMessages } from '../chat-actions';
import { CHAT, makeHost, ref } from './chat-action-kit';

const STORAGE_KEY = 'mf:held-queue';
const rows = () => recordsOf(CHAT);
const hold = (id: string, second: number, options?: { unconfirmed?: boolean; attachmentIds?: string[] }) =>
  useHeldQueue
    .getState()
    .hold(CHAT, ref(id, second, { attachmentIds: options?.attachmentIds }), { unconfirmed: options?.unconfirmed });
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
  ['the shown row now may have been sent', () => hold('a', 1, { unconfirmed: true })],
  ['the shown row was edited', () => useHeldQueue.getState().edit(CHAT, 'a', 'changed')],
  ['the shown row was removed', () => drop('a')],
])('sends nothing and claims nothing when %s', async (_what, change) => {
  hold('a', 1);
  const rig = makeHost();
  change();
  const before = rows();

  expect(await sendHeldMessages(rig.host, 'a', [shown('a')])).toBe('changed');

  expect(rig.prompts()).toEqual([]);
  expect(rows()).toEqual(before);
});

it('checks the batch against what another window stored, not this window’s stale copy', async () => {
  hold('a', 1);
  const stored = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
  const b = { ...stored.state.byChat[CHAT][0], messageId: 'b', content: 'text b', timestamp: ref('b', 2).timestamp };
  stored.state.byChat[CHAT].push({ ...b, unconfirmed: true });
  localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
  const rig = makeHost();

  expect(await sendHeldMessages(rig.host, 'a', [shown('a')])).toBe('changed');
  expect(rig.prompts()).toEqual([]);
  expect(rows().map(({ messageId }) => messageId)).toEqual(['a', 'b']);
});

it('does not send a held row the transcript already shows as queued', async () => {
  hold('a', 1);
  hold('queued', 2);
  const rig = makeHost({ queued: [ref('queued', 2)] });

  expect(await sendHeldMessages(rig.host, 'a', [shown('a')])).toBeUndefined();

  expect(rig.prompts()).toEqual([['text a', {}]]);
  expect(rows().map(({ messageId }) => messageId)).toEqual(['queued']);
  expect(rows()[0]).not.toHaveProperty('claim');
});
