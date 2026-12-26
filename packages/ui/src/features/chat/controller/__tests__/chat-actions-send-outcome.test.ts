// @vitest-environment jsdom
/** What becomes of a written send once its prompt has an outcome other than insertion. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AppendMessage } from '@assistant-ui/react';
import type { PromptDraft } from '@qlan-ro/mainframe-types';
import type { PromptOutcome } from '@qlan-ro/mainframe-client-core/controller/acp-prompt-submissions';

vi.mock('../../../../lib/api/attachments', () => ({ uploadAttachments: vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn(), info: vi.fn() } }));

import { uploadAttachments } from '../../../../lib/api/attachments';
import { useHeldQueue } from '../../composer/queue/held-queue-store';
import { getUnsent, holdUnsent, unsentMetadata } from '../../composer/unsent/unsent-store';
import { mfToast } from '@/lib/toast';
import { retryChatMessage, sendChatMessage } from '../chat-actions';
import { keyedMessageId } from '../keyed-message-id';
import { holdParked, reconcileKnown } from '../remove-queued';
import { CHAT, makeHost, ref } from './chat-action-kit';
import { makeCompleteAttachment, makeMsg } from './acp-test-kit';

const WRITTEN_AT = '2026-11-24T10:00:05.000Z';
const QUEUED_AT = '2026-11-24T10:00:06.000Z';
const withdrawn = (reason: string, draft?: PromptDraft): PromptOutcome => ({
  kind: 'withdrawn',
  reason,
  ...(draft && { draft }),
  error: { code: -32800 },
});
/** What the daemon last queued, after another device edited it. */
const edited = (messageId: string, content: string): PromptDraft => ({
  messageId,
  content,
  attachmentIds: ['att-1', 'att-2'],
  timestamp: QUEUED_AT,
});
const held = () => useHeldQueue.getState().byChat[CHAT] ?? [];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(uploadAttachments).mockResolvedValue(['att-1']);
  useHeldQueue.setState({ byChat: {} });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(WRITTEN_AT));
});
afterEach(() => void vi.useRealTimers());

const own = { content: 'later', attachmentIds: ['att-1'], timestamp: WRITTEN_AT };
it.each<[string, PromptOutcome, object | null]>([
  ['a Stop withdrew comes back as a held row, where it stood', withdrawn('session_cancel'), own],
  ['the session closed under comes back the same way', withdrawn('closed'), own],
  ['the user removed goes for good', withdrawn('removed'), null],
  [
    'a Stop withdrew after an edit elsewhere comes back as the daemon last queued it',
    withdrawn('session_cancel', edited('q-7', 'later, reworded')),
    { messageId: 'q-7', content: 'later, reworded', attachmentIds: ['att-1', 'att-2'], timestamp: QUEUED_AT },
  ],
  ['the user removed after an edit elsewhere goes for good', withdrawn('removed', edited('q-7', 'reworded')), null],
])('a send %s', async (_name, outcome, back) => {
  const rig = makeHost({ running: true });
  const draft = { text: 'later', items: [], attachments: [], references: {} };
  const id = holdUnsent({ threadId: CHAT, draft, sent: [], existingSession: true });
  const message = { ...makeMsg('later', [makeCompleteAttachment('a.png')]), metadata: unsentMetadata(id) };
  await sendChatMessage(rig.host, message as unknown as AppendMessage);
  vi.setSystemTime(new Date('2026-11-24T10:00:09.000Z'));

  await rig.settle(0, outcome);

  expect(rig.pending()).toBeUndefined();
  expect(getUnsent(id)).toBeUndefined();
  expect(held()).toMatchObject(back ? [back] : []);
});

it.each([
  ['as the daemon queued them', (index: number) => withdrawn('session_cancel', edited(`q-${index}`, 'again'))],
  ['by a daemon that sends no copy', () => withdrawn('session_cancel')],
])('gives back two sends of the same text, %s, as two rows', async (_name, outcome) => {
  const rig = makeHost({ running: true });
  await sendChatMessage(rig.host, makeMsg('again'));
  await sendChatMessage(rig.host, makeMsg('again'));

  for (const index of [0, 1]) await rig.settle(index, outcome(index));

  expect(held().map((row) => row.content)).toEqual(['again', 'again']);
  expect(new Set(held().map((row) => row.messageId)).size).toBe(2);
});

it.each([true, false])('writes a withdrawn send down unless the session is temporary (%s)', async (temporary) => {
  localStorage.clear();
  const rig = makeHost({ running: true, chat: { temporary } });
  await sendChatMessage(rig.host, makeMsg('private words'));

  await rig.settle(0, withdrawn('session_cancel'));

  expect(held()).toMatchObject([{ content: 'private words' }]);
  expect((localStorage.getItem('mf:held-queue') ?? '').includes('private words')).toBe(!temporary);
});

it.each<[string, PromptOutcome, string]>([
  ['withdrawn by a Stop', withdrawn('session_cancel'), 'none'],
  ['that may have arrived', { kind: 'uncertain', error: new Error('connection closed') }, 'unknown'],
])(
  'keeps a draft’s first message %s for its composer, with its files, and holds nothing',
  async (_name, outcome, delivery) => {
    const draft = { text: 'hi', items: [], attachments: [], references: {} };
    const id = holdUnsent({ threadId: CHAT, draft, sent: [] });
    const rig = makeHost();
    const message = { ...makeMsg('hi', [makeCompleteAttachment('a.png')]), metadata: unsentMetadata(id) };
    await sendChatMessage(rig.host, message as unknown as AppendMessage);

    await rig.settle(0, outcome);

    expect(rig.pending()).toMatchObject({ status: 'failed', stage: 'send', attachments: [{ name: 'a.png' }] });
    expect(getUnsent(id)?.failure?.delivery).toBe(delivery);
    expect(held()).toEqual([]);
  },
);

it('holds a draft’s first message a Stop withdrew after an edit elsewhere, as edited, and nothing for its composer', async () => {
  const draft = { text: 'hi', items: [], attachments: [], references: {} };
  const id = holdUnsent({ threadId: CHAT, draft, sent: [] });
  const rig = makeHost();
  await sendChatMessage(rig.host, { ...makeMsg('hi'), metadata: unsentMetadata(id) } as unknown as AppendMessage);

  await rig.settle(0, withdrawn('session_cancel', edited('q-1', 'hi there')));

  expect(rig.pending()).toBeUndefined();
  expect(getUnsent(id)).toBeUndefined();
  expect(held()).toMatchObject([{ messageId: 'q-1', content: 'hi there' }]);
});

it('keeps a message whose upload fails as one not sent, and Retry sends it', async () => {
  const rig = makeHost();
  const draft = { text: 'look', items: [], attachments: [], references: {} };
  const sent = [makeCompleteAttachment('a.png')];
  const id = holdUnsent({ threadId: CHAT, draft, sent, existingSession: true });
  const message = { ...makeMsg('look', sent), metadata: unsentMetadata(id) } as unknown as AppendMessage;
  vi.mocked(uploadAttachments).mockRejectedValueOnce(new Error('The worker is offline.'));

  // A workspace tab sends straight through the controller, with nothing around it to record the failure.
  await expect(sendChatMessage(rig.host, message)).rejects.toThrow('offline');

  expect(getUnsent(id)?.failure).toMatchObject({ delivery: 'none' });
  expect(mfToast.error).toHaveBeenCalledOnce();
  await retryChatMessage(rig.host, rig.pending()!.clientId);
  expect(rig.prompts()).toEqual([['look', { attachmentIds: ['att-1'] }]]);
});

it('drops a send that seemed lost once the daemon shows it, so Edit cannot send it a second time', async () => {
  const rig = makeHost();
  const draft = { text: 'look', items: [], attachments: [], references: {} };
  const id = holdUnsent({ threadId: CHAT, draft, sent: [], existingSession: true });
  await sendChatMessage(rig.host, { ...makeMsg('look'), metadata: unsentMetadata(id) } as unknown as AppendMessage);
  await rig.settle(0, { kind: 'uncertain', error: new Error('connection closed') });
  expect(getUnsent(id)?.failure).toMatchObject({ delivery: 'unknown' });

  await reconcileKnown(rig.host, new Set(['another message']));
  expect(getUnsent(id)).toBeDefined();
  await reconcileKnown(rig.host, new Set([await keyedMessageId(CHAT, rig.keys()[0]!)]));

  expect(getUnsent(id)).toBeUndefined();
  expect(rig.pending()).toBeUndefined();
});

it('marks what a Stop left parked for the field, but not a send of this window the Stop gives back itself', async () => {
  const rig = makeHost({ running: true, queued: [ref('phone', 1), ref('stuck', 2, { delivery: 'unconfirmed' })] });
  await sendChatMessage(rig.host, makeMsg('mine'));
  const mine = await keyedMessageId(CHAT, rig.keys()[0]!);
  rig.host.dispatch({
    type: 'queued.snapshot',
    refs: [ref('phone', 1), ref('stuck', 2, { delivery: 'unconfirmed' }), ref(mine, 3)],
  });

  await holdParked(rig.host);

  expect(held()).toMatchObject([{ messageId: 'phone', back: { state: 'asking', stopped: true } }]);
});

it.each(['inserted', 'withdrawn', 'uncertain'] as const)(
  'starts the attached task only when the first prompt is accepted (%s)',
  async (kind) => {
    const rig = makeHost({ running: false });
    let status = 'open';
    const task = {
      title: 'Clock',
      prompt: 'Check the clock',
      accepted: async () => {
        status = 'in_progress';
      },
    };
    const draft = { text: '', items: [], attachments: [], references: {} };
    const id = holdUnsent({
      threadId: CHAT,
      draft,
      setup: { projectId: 'project', adapterId: 'claude', taskKey: 'todo:t3', task },
      sent: [],
      existingSession: false,
    });
    const message = { ...makeMsg(task.prompt), metadata: unsentMetadata(id) };
    await sendChatMessage(rig.host, message as unknown as AppendMessage);
    expect(status).toBe('open');
    if (kind === 'uncertain') {
      await rig.settle(0, { kind, error: new Error('connection closed') });
      expect(status).toBe('open');
      await reconcileKnown(rig.host, new Set([await keyedMessageId(CHAT, rig.keys()[0]!)]));
      expect(status).toBe('in_progress');
      return;
    }
    await rig.settle(0, kind === 'inserted' ? { kind, messageId: 'm1' } : withdrawn('session_cancel'));
    expect(status).toBe(kind === 'inserted' ? 'in_progress' : 'open');
  },
);

it('keeps the last edit and files when Stop still lists a message it already returned', async () => {
  const rig = makeHost({ running: true });
  await sendChatMessage(rig.host, makeMsg('before'));
  const mine = await keyedMessageId(CHAT, rig.keys()[0]!);
  rig.host.dispatch({ type: 'queued.snapshot', refs: [ref(mine, 1)] });
  await rig.settle(0, withdrawn('session_cancel', edited(mine, 'after')));

  await holdParked(rig.host);

  expect(held()).toMatchObject([{ messageId: mine, content: 'after', attachmentIds: ['att-1', 'att-2'] }]);
});
