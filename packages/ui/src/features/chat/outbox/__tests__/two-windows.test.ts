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

async function refusedInBoth() {
  const first = await openWindow();
  await first.send();
  await first.rig.settle(0, REFUSED);
  const second = await openWindow();
  const { id } = first.record()!;
  expect(second.record()).toBeUndefined();
  return { first, second, id };
}

it('only the owner can remove or edit a live row', async () => {
  const { first, second, id } = await refusedInBoth();
  second.remove(id);
  expect(first.record()?.id).toBe(id);
  expect(await second.edit(id)).toBe(false);
  first.remove(id);
  first.die();
  await second.outbox.adoptOrphans();
  expect(second.record()).toBeUndefined();
});

it('does not take ownership or edit a durable row if storage refuses', async () => {
  const { first, second, id } = await refusedInBoth();
  const third = await openWindow();
  first.die();
  const fail = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw Error('full');
  });
  await second.outbox.adoptOrphans();
  expect(second.record()).toBeUndefined();
  fail.mockRestore();
  await Promise.all([second.outbox.adoptOrphans(), third.outbox.adoptOrphans()]);
  expect([second.record(), third.record()].filter(Boolean)).toHaveLength(1);
  const live = second.record() ? second : third;
  const editing = live.edit(id);
  live.remove(id);
  expect(await editing).toBe(true);
  expect(live.box().text).toBe('ship it');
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
  await Promise.all([first.collect(), second.collect()]);
  expect([first.box().text, second.box().text].filter(Boolean)).toEqual(['ship it']);
});

it('does not send a message without the files only the other window has', async () => {
  const first = await openWindow();
  api.upload.mockRejectedValueOnce(new Error('offline'));
  await first.send({ ...makeMsg('ship it'), attachments: [PLAN] }).catch(() => {});
  const { id } = first.record()!;

  const second = await openWindow();
  expect(second.record()).toBeUndefined();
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
  expect(second.record()).toBeUndefined();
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
  const fields = { id: 'q1', messageId: 'q1', state: 'asking', queued: true, temporary: false, message } as const;
  first.outbox.add(first.outbox.scope(CHAT), fields);
  const second = await openWindow();
  await second.collect();
  expect(second.takeQueued).not.toHaveBeenCalled();

  first.die();
  await second.outbox.adoptOrphans();
  await second.collect();
  expect(second.takeQueued).toHaveBeenCalledExactlyOnceWith('q1');
  expect(second.box()).toEqual({ text: 'ship it', files: [] });
});

it('a third window cannot take a live placement after takeover', async () => {
  const first = await openWindow();
  await first.send();
  await first.rig.settle(0, REFUSED);
  const { id } = first.record()!;
  const second = await openWindow();
  const third = await openWindow();
  first.die();
  await second.outbox.adoptOrphans();
  await second.edit(id);
  await third.outbox.adoptOrphans();
  await third.edit(id);
  expect([second.box().text, third.box().text]).toEqual(['ship it', '']);
  expect(third.record()).toBeUndefined();
});

it('a withdrawal in the sender leaves the other window’s pending take-back intact', async () => {
  const sender = await openWindow();
  const other = await openWindow();
  const { keyedMessageId } = await import('../../controller/keyed-message-id');
  const { ref } = await import('../../controller/__tests__/chat-action-kit');
  await sender.send();
  const row = ref(await keyedMessageId(CHAT, sender.rig.keys()[0]!), 1, {
    content: 'ship it',
    timestamp: new Date().toISOString(),
  });
  let cancel!: () => void;
  other.takeQueued.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        cancel = () => resolve({ outcome: 'cancelled', message: row });
      }),
  );
  const taking = other.pencil(row);
  await vi.waitFor(() => expect(cancel).toBeDefined());
  await sender.rig.settle(0, { kind: 'withdrawn', reason: 'removed', error: new Error('removed') });
  cancel();
  await taking;
  sender.takeQueued.mockResolvedValue({ outcome: 'not_found' });
  api.status.mockResolvedValue({ state: 'not_found' });
  await sender.pencil(row);
  expect([sender.box().text, other.box().text]).toEqual(['', 'ship it']);
  expect(other.record()?.state).toBe('placed');
});

it('does not cancel a queued message if the take-back cannot be saved', async () => {
  const first = await openWindow();
  const { ref } = await import('../../controller/__tests__/chat-action-kit');
  vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw Error('full');
  });
  await expect(first.pencil(ref('q', 1))).rejects.toThrow();
  expect(first.takeQueued).not.toHaveBeenCalled();
  expect(first.box()).toEqual(EMPTY);
});

it('never overwrites another owner when two senders supply the same local id', async () => {
  const first = await openWindow();
  const second = await openWindow();
  for (const [app, text] of [
    [first, 'one'],
    [second, 'two'],
  ] as const) {
    app.outbox.add(app.outbox.scope(CHAT), { id: 'common', state: 'failed', message: { text }, temporary: false });
  }
  first.die();
  await second.outbox.adoptOrphans();
  expect(
    second.outbox
      .recordsOf(CHAT)
      .map((row) => row.message?.text)
      .sort(),
  ).toEqual(['one', 'two']);
});

it('cannot write before the lifetime lock is granted', async () => {
  vi.resetModules();
  let grant!: () => void;
  const request = async (_name: string, options: unknown, callback?: (lock: object) => void) => {
    if (callback) return callback({});
    await new Promise<void>((resolve) => {
      grant = resolve;
    });
    return (options as () => Promise<never>)();
  };
  vi.stubGlobal('navigator', { userAgent: navigator.userAgent, platform: navigator.platform, locks: { request } });
  const app = await import('../outbox');
  const id = app.add(app.scope(CHAT), { state: 'failed', message: { text: 'still visible' }, temporary: false });
  expect(app.getRecord(id)?.unsaved).toBe(true);
  expect(localStorage.getItem('mf:outbox:' + id)).toBeNull();
  grant();
  await app.openOutbox();
  expect(localStorage.getItem('mf:outbox:' + id)).toContain('still visible');
});

it('saves and adopts messages when the browser denies access to Web Locks', async () => {
  vi.stubGlobal('navigator', {
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    locks: {
      request: async () => {
        throw Error('denied');
      },
    },
  });
  const first = await openWindow();
  await first.send();
  await first.rig.settle(0, REFUSED);
  expect(first.record()?.unsaved).toBeUndefined();
  first.die();
  const next = await openWindow();
  expect(next.record()?.message?.text).toBe('ship it');
});

it('honors removal on a new answered pencil after recovering an interrupted one', async () => {
  const first = await openWindow();
  const message = { text: 'again' };
  first.outbox.add(first.outbox.scope(CHAT), { message, state: 'asking', messageId: 'old', temporary: false });
  first.die();
  const app = await openWindow();
  await app.collect();
  const id = app.submitBox(CHAT, { message })!;
  await app.send({ ...makeMsg(message.text), metadata: app.outbox.outboxMetadata(id) } as ReturnType<typeof makeMsg>);
  app.clear();
  app.takeQueued.mockImplementationOnce(async () => {
    await app.rig.settle(0, { kind: 'withdrawn', reason: 'removed', error: Error('removed') });
    return { outcome: 'not_found' };
  });
  api.status.mockResolvedValue({ state: 'not_found' });
  await app.pencil(app.ref(await app.keyedMessageId(CHAT, app.rig.keys()[0]!), 1, { content: message.text }));
  expect(app.box()).toEqual(EMPTY);
  expect(app.record()).toBeUndefined();
});
