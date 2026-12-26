// @vitest-environment jsdom
/** What becomes of a written send once its prompt has an outcome other than insertion. */
import { useCloudAccount } from '@/features/cloud/account';
import { withSendKey } from '../steer';
import { add, restartOutbox } from '@/features/chat/outbox/__tests__/outbox-kit';
import { getRecord, outboxMetadata, recordsOf } from '@/features/chat/outbox/outbox';
import { heldRows, onDisk, resetOutbox } from '@/features/chat/outbox/__tests__/outbox-kit';
import { saw } from '@/features/chat/outbox/reconcile';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AppendMessage } from '@assistant-ui/react';
import type { PromptDraft } from '@qlan-ro/mainframe-types';
import type { PromptOutcome } from '@qlan-ro/mainframe-client-core/controller/acp-prompt-submissions';

vi.mock('../../../../lib/api/attachments', () => ({ uploadAttachments: vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/api/chats', async (original) => ({ ...(await original()), cancelQueuedMessage: vi.fn() }));

import { uploadAttachments } from '../../../../lib/api/attachments';
import { cancelQueuedMessage } from '@/lib/api/chats';
import { mfToast } from '@/lib/toast';
import { retryChatMessage, sendChatMessage } from '../chat-actions';
import { keyedMessageId } from '../keyed-message-id';
import { holdParked, removeQueuedMessage } from '../remove-queued';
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
const held = () => heldRows(CHAT);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(uploadAttachments).mockResolvedValue(['att-1']);
  resetOutbox();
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
    { content: 'later, reworded', attachmentIds: ['att-1', 'att-2'], timestamp: QUEUED_AT },
  ],
  ['the user removed after an edit elsewhere goes for good', withdrawn('removed', edited('q-7', 'reworded')), null],
])('a send %s', async (_name, outcome, back) => {
  const rig = makeHost({ running: true });
  const draft = { text: 'later', items: [], attachments: [], references: {} };
  const id = add({ chat: CHAT, draft });
  const message = { ...makeMsg('later', [makeCompleteAttachment('a.png')]), metadata: outboxMetadata(id) };
  await sendChatMessage(rig.host, message as unknown as AppendMessage);
  vi.setSystemTime(new Date('2026-11-24T10:00:09.000Z'));

  await rig.settle(0, outcome);

  expect(rig.pending()).toBeUndefined();
  expect(held()).toMatchObject(back ? [back] : []);
  expect(recordsOf(CHAT)).toHaveLength(back ? 1 : 0);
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
  expect(onDisk().includes('private words')).toBe(!temporary);
});

it.each<[string, PromptOutcome, string]>([
  ['withdrawn by a Stop', withdrawn('session_cancel'), 'failed'],
  ['that may have arrived', { kind: 'uncertain', error: new Error('connection closed') }, 'uncertain'],
])(
  'keeps a draft’s first message %s for its composer, with its files, and holds nothing',
  async (_name, outcome, state) => {
    const draft = { text: 'hi', items: [], attachments: [], references: {} };
    const id = add({ chat: CHAT, draft, first: true });
    const rig = makeHost();
    const message = { ...makeMsg('hi', [makeCompleteAttachment('a.png')]), metadata: outboxMetadata(id) };
    await sendChatMessage(rig.host, message as unknown as AppendMessage);

    await rig.settle(0, outcome);

    expect(rig.pending()).toMatchObject({ status: 'failed', stage: 'send', attachments: [{ name: 'a.png' }] });
    expect(getRecord(id)).toMatchObject({ state, draft });
    expect(held()).toEqual([]);
  },
);

it('holds a draft’s first message a Stop withdrew after an edit elsewhere, as edited, and nothing for its composer', async () => {
  const draft = { text: 'hi', items: [], attachments: [], references: {} };
  const id = add({ chat: CHAT, draft, first: true });
  const rig = makeHost();
  await sendChatMessage(rig.host, { ...makeMsg('hi'), metadata: outboxMetadata(id) } as unknown as AppendMessage);

  await rig.settle(0, withdrawn('session_cancel', edited('q-1', 'hi there')));

  expect(rig.pending()).toBeUndefined();
  expect(recordsOf(CHAT)).toMatchObject([{ messageId: 'q-1', state: 'returned', message: { text: 'hi there' } }]);
  expect(recordsOf(CHAT)[0]?.draft).toBeUndefined();
});

it('keeps a message whose upload fails as one not sent, and Retry sends it', async () => {
  const rig = makeHost();
  const draft = { text: 'look', items: [], attachments: [], references: {} };
  const sent = [makeCompleteAttachment('a.png')];
  const id = add({ chat: CHAT, draft });
  const message = { ...makeMsg('look', sent), metadata: outboxMetadata(id) } as unknown as AppendMessage;
  vi.mocked(uploadAttachments).mockRejectedValueOnce(new Error('The worker is offline.'));

  // A workspace tab sends straight through the controller, with nothing around it to record the failure.
  await expect(sendChatMessage(rig.host, message)).rejects.toThrow('offline');

  expect(getRecord(id)).toMatchObject({ state: 'failed', draft });
  expect(mfToast.error).toHaveBeenCalledOnce();
  await retryChatMessage(rig.host, rig.pending()!.clientId);
  expect(rig.prompts()).toEqual([['look', { attachmentIds: ['att-1'] }]]);
});

it('drops a send that seemed lost once the daemon shows it, so Edit cannot send it a second time', async () => {
  const rig = makeHost();
  const draft = { text: 'look', items: [], attachments: [], references: {} };
  const id = add({ chat: CHAT, draft });
  await sendChatMessage(rig.host, { ...makeMsg('look'), metadata: outboxMetadata(id) } as unknown as AppendMessage);
  await rig.settle(0, { kind: 'uncertain', error: new Error('connection closed') });
  expect(getRecord(id)?.state).toBe('uncertain');

  await saw(CHAT, new Set(['another message']), 'transcript');
  expect(getRecord(id)).toBeDefined();
  await saw(CHAT, new Set([await keyedMessageId(CHAT, rig.keys()[0]!)]), 'transcript');

  expect(getRecord(id)).toBeUndefined();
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

  expect(recordsOf(CHAT)).toMatchObject([
    { messageId: 'phone', state: 'asking', stopped: true },
    { state: 'sending', message: { text: 'mine' } },
  ]);
});

it('keeps the last edit and files when Stop still lists a message it already returned', async () => {
  const rig = makeHost({ running: true });
  await sendChatMessage(rig.host, makeMsg('before'));
  const mine = await keyedMessageId(CHAT, rig.keys()[0]!);
  rig.host.dispatch({ type: 'queued.snapshot', refs: [ref(mine, 1)] });
  await rig.settle(0, withdrawn('session_cancel', edited(mine, 'after')));

  await holdParked(rig.host);

  expect(held()).toMatchObject([{ content: 'after', attachmentIds: ['att-1', 'att-2'] }]);
  expect(recordsOf(CHAT)).toHaveLength(1);
});

it('does not take the removal of a queued message, after a lost reply, for its acceptance', async () => {
  const rig = makeHost({ running: true });
  const setup = { projectId: 'p1', adapterId: 'claude', taskKey: 'issue:p1:i1' } as const;
  const id = add({ chat: CHAT, setup });
  await sendChatMessage(rig.host, { ...makeMsg('task'), metadata: outboxMetadata(id) } as unknown as AppendMessage);
  await rig.settle(0, { kind: 'uncertain', error: new Error('connection closed') });
  vi.mocked(cancelQueuedMessage).mockResolvedValue('cancelled');
  expect(await removeQueuedMessage(rig.host, await keyedMessageId(CHAT, rig.keys()[0]!))).toBe(true);
  // An accepted one would stay until Cloud has moved its task.
  expect(recordsOf(CHAT)).toEqual([]);
});

it('a late Stop keeps every parked row on the original worker', async () => {
  const { getActiveDaemon, setActiveDaemon } = await import('@/lib/daemon/active-daemon');
  const original = getActiveDaemon();
  const rig = makeHost({ queued: [ref('a', 1), ref('b', 2)] });
  const stop = holdParked(rig.host);
  setActiveDaemon({ ...original, id: 'elsewhere', kind: 'remote' });
  try {
    await stop;
    expect(recordsOf(CHAT)).toEqual([]);
  } finally {
    setActiveDaemon(original);
  }
  expect(recordsOf(CHAT)).toHaveLength(2);
});

it('retries a phone photo with the same key and bytes after a restart during upload', async () => {
  const first = makeHost({ chat: { temporary: false } });
  const photo = { ...makeMsg('look', [makeCompleteAttachment('a.png')]), runConfig: withSendKey(undefined, 'phone') };
  vi.mocked(uploadAttachments).mockImplementationOnce(() => new Promise(() => {}));
  void sendChatMessage(first.host, photo, { inTranscript: true });
  await vi.waitFor(() => expect(uploadAttachments).toHaveBeenCalled());
  await restartOutbox();
  const next = makeHost({ chat: { temporary: false } });
  const again = (name: string) =>
    sendChatMessage(next.host, { ...photo, attachments: [makeCompleteAttachment(name)] }, { inTranscript: true });
  await expect(again('different.png')).rejects.toThrow();
  await again('a.png');
  expect(next.keys()).toEqual(['phone']);
  expect(next.prompts()).toEqual([['look', { attachmentIds: ['att-1'] }]]);
  await next.settle(0, { kind: 'inserted', messageId: 'photo' });
  expect(recordsOf(CHAT)).toEqual([]);
});

it('does not start a reopened Cloud issue when history arrives during load', async () => {
  const rig = makeHost({ chat: { temporary: false, taskKey: 'issue:p1:i1', adapterId: 'claude' } });
  useCloudAccount.setState({ account: { profile: { id: 'a' } } as never });
  rig.host.load = async () => {
    const history = rig.host.getState();
    rig.host.getState = () => ({ ...history, messages: [{ id: 'earlier', role: 'user', content: [] } as never] });
  };
  try {
    await sendChatMessage(rig.host, makeMsg('continue'));
    await rig.settle(0, { kind: 'inserted', messageId: 'next' });
    expect(recordsOf(CHAT)).toEqual([]);
  } finally {
    useCloudAccount.setState({ account: null });
  }
});
