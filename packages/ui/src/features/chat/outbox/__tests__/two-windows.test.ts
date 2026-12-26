// @vitest-environment jsdom
/** Two windows on one chat, the second not told yet what the first just did: a message is in one place, and goes once. */
import type { CompleteAttachment } from '@assistant-ui/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PromptOutcome } from '@qlan-ro/mainframe-client-core/controller/acp-prompt-submissions';
import { PROMPT_REFUSED } from '@qlan-ro/mainframe-types';
import { makeMsg } from '../../controller/__tests__/acp-test-kit';
import { CHAT, openWindow, useSharedLocks } from './two-windows-kit';

const api = vi.hoisted(() => ({ upload: vi.fn(), status: vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/api/chats', () => ({ queuedMessageStatus: api.status }));
vi.mock('@/lib/api/attachments', () => ({ uploadAttachments: api.upload, getAttachment: vi.fn() }));

const REFUSED: PromptOutcome = {
  kind: 'refused',
  error: { code: PROMPT_REFUSED, data: { '_mainframe.dev': { reason: 'busy', neverDelivered: true } } },
};
const PLAN: CompleteAttachment = {
  ...{ id: 'plan', type: 'document', name: 'plan.txt', contentType: 'text/plain' },
  ...{ status: { type: 'complete' }, content: [{ type: 'text', text: 'data:text/plain;base64,YQ==' }] },
};
const EMPTY = { text: '', files: [] };
const never = () => new Promise<never>(() => {});

beforeEach(() => {
  localStorage.clear();
  api.upload.mockReset().mockResolvedValue(['up-1']);
  useSharedLocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A message refused in the first window, and a second window that shows it too. */
async function refusedInBoth() {
  const first = await openWindow();
  await first.send();
  await first.rig.settle(0, REFUSED);
  const second = await openWindow();
  const { id } = first.record()!;
  expect(second.record()).toMatchObject({ id, state: 'failed' });
  return { first, second, id };
}

it('does not send what the other window removed', async () => {
  const { first, second, id } = await refusedInBoth();
  second.remove(id);
  expect(await first.retry(id)).toBe(false);
  expect(first.rig.prompts()).toHaveLength(1);
  expect(first.record()).toBeUndefined();
});

it('does not remove what the other window is sending', async () => {
  const { first, second, id } = await refusedInBoth();
  expect(await second.retry(id)).toBe(true);
  first.remove(id);
  await second.rig.settle(0, REFUSED);
  expect(second.record()).toMatchObject({ id, state: 'failed', message: { text: 'ship it' } });
  expect((await openWindow()).record()).toMatchObject({ id, state: 'failed' });
});

it('sends once when Send now is pressed in both', async () => {
  const { first, second, id } = await refusedInBoth();
  const went = await Promise.all([first.retry(id), second.retry(id)]);
  expect(went.sort()).toEqual([false, true]);
  expect(first.rig.prompts().length + second.rig.prompts().length).toBe(2);
});

it('puts a message edited in both into one message box', async () => {
  const { first, second, id } = await refusedInBoth();
  await Promise.all([first.edit(id), second.edit(id)]);
  expect([first.box(), second.box()]).toEqual([{ text: 'ship it', files: [] }, EMPTY]);
  expect(await second.edit(id)).toBe(false);
  expect(second.box()).toEqual(EMPTY);
});

it('gives a message a Stop took back to one of the two message boxes on screen', async () => {
  const first = await openWindow();
  const second = await openWindow();
  await first.send();
  await first.rig.settle(0, { kind: 'withdrawn', reason: 'session_cancel', error: new Error('stopped') });
  second.outbox.refresh();
  await Promise.all([first.collect(), second.collect()]);
  expect([first.box().text, second.box().text].filter(Boolean)).toEqual(['ship it']);
});

it('does not send a message without the files only the other window has', async () => {
  const first = await openWindow();
  api.upload.mockRejectedValueOnce(new Error('offline'));
  await first.send({ ...makeMsg('ship it'), attachments: [PLAN] }).catch(() => {});
  const { id } = first.record()!;

  const second = await openWindow();
  expect(second.record()).toMatchObject({ lost: ['plan.txt'] });
  expect(await second.retry(id)).toBe(false);
  expect(second.rig.prompts()).toEqual([]);

  expect(await first.retry(id)).toBe(true);
  expect(first.rig.prompts()).toEqual([['ship it', { attachmentIds: ['up-1'] }]]);
});

it.each([
  ['before it was written, may be sent again', false, { state: 'failed' }],
  ['before the answer, may have arrived', true, { state: 'uncertain' }],
] as const)('a message of a window that closed %s', async (_when, written, left) => {
  const first = await openWindow();
  if (!written) first.rig.host.load = never;
  void first.send();
  await vi.waitFor(() => expect(first.record()).toMatchObject(written ? { written: true } : { state: 'sending' }));
  const { id, key } = first.record()!;
  const second = await openWindow();
  expect(second.record()).toMatchObject({ state: 'sending' });
  expect(await second.retry(id)).toBe(false);

  first.die();
  await second.outbox.adoptOrphans();
  expect(second.record()).toMatchObject({ id, key, ...left });
  expect(await second.retry(id)).toBe(true);
  expect(second.rig.keys()).toEqual([key]);
});

it('a message in the box of a window that closed comes back in the other one', async () => {
  const { first, second, id } = await refusedInBoth();
  await first.edit(id);
  second.outbox.refresh();
  await second.collect();
  expect(second.box()).toEqual(EMPTY);

  first.die();
  await second.outbox.adoptOrphans();
  await second.collect();
  expect(second.box()).toEqual({ text: 'ship it', files: [] });
});

it('asks the daemon again for a message whose window closed before the answer', async () => {
  const first = await openWindow();
  const message = { text: 'ship it' };
  first.outbox.add({ id: 'q1', chat: CHAT, messageId: 'q1', state: 'asking', queued: true, temporary: false, message });
  const second = await openWindow();
  await second.collect();
  expect(second.takeQueued).not.toHaveBeenCalled();

  first.die();
  await second.outbox.adoptOrphans();
  await second.collect();
  expect(second.takeQueued).toHaveBeenCalledExactlyOnceWith('q1');
  expect(second.box()).toEqual({ text: 'ship it', files: [] });
});
