// @vitest-environment jsdom
/** Sending from the composer: steered, queued or plain, with attachments, and what a failure gives back. */
import { add } from '@/features/chat/outbox/__tests__/outbox-kit';
import { getRecord, outboxMetadata } from '@/features/chat/outbox/outbox';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AppendMessage } from '@assistant-ui/react';
import type { ChatStateEvent, ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { TranscriptMessageLike } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';

vi.mock('../../../../lib/api/attachments', () => ({ uploadAttachments: vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn(), info: vi.fn() } }));

import { mfToast } from '@/lib/toast';
import { uploadAttachments } from '../../../../lib/api/attachments';
import { publishCommands } from '../../commands/command-registry';
import { sendChatMessage } from '../chat-actions';
import { keyedMessageId } from '../keyed-message-id';
import { projectChatThreadMessages } from '../project-messages';
import { withSteer } from '../steer';
import { CHAT, makeHost, ref } from './chat-action-kit';
import { makeCompleteAttachment, makeMsg } from './acp-test-kit';

const upload = vi.mocked(uploadAttachments);

beforeEach(() => {
  vi.clearAllMocks();
  upload.mockResolvedValue(['att-1']);
  publishCommands([{ name: 'launch-config', description: 'Generate launch.json', source: 'mainframe' }]);
});

const steered = (message: AppendMessage): AppendMessage => ({ ...message, runConfig: withSteer(undefined) });
const userTurns = (state: ChatThreadState) => projectChatThreadMessages(state).filter(({ role }) => role === 'user');
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

it.each([
  { name: 'a steered message mid-turn', message: steered(makeMsg('now')), running: true, meta: { delivery: 'steer' } },
  { name: 'a plain one mid-turn, as a queue row', message: makeMsg('later'), running: true, meta: {}, queueing: true },
  {
    name: 'a plain one mid-turn to a daemon that shows no queue, as a bubble',
    message: makeMsg('later'),
    running: true,
    meta: {},
    showsQueue: false,
  },
  { name: 'a steered one with no turn to steer', message: steered(makeMsg('hello')), running: false, meta: {} },
  {
    name: 'a built-in command mid-turn, held as a queue row and never steered',
    message: steered(makeMsg('/launch-config for the api')),
    running: true,
    meta: {},
    queueing: true,
  },
])('sends $name, and pins the transcript to it', async ({ message, running, meta, queueing, showsQueue }) => {
  const { host, events, prompts, keys } = makeHost({ running, showsQueue });
  const text = (message.content[0] as { text: string }).text;

  await sendChatMessage(host, message);

  expect(prompts()).toEqual([[text, meta]]);
  const shown = events.flatMap((event) => (event.type === 'local.message.queued' ? [event.pending] : []));
  expect(shown).toEqual([expect.objectContaining({ text, idempotencyKey: keys()[0] })]);
  expect(shown[0]!.sendMeta?.delivery).toBe(meta.delivery);
  expect(shown[0]!.queueing).toBe(queueing);
  expect(userTurns(host.getState())).toHaveLength(queueing ? 0 : 1);
  expect(host.announceUserSend).toHaveBeenCalledOnce();
});

it('shows a built-in command the daemon holds mid-turn as its queue row alone', async () => {
  const { host, keys } = makeHost({ running: true });
  await sendChatMessage(host, makeMsg('/launch-config'));
  const held = ref(await keyedMessageId(CHAT, keys()[0]!), 1, { content: '/launch-config' });

  host.dispatch({ type: 'queued.snapshot', refs: [held] });

  expect(Object.values(host.getState().interactions.queued)).toEqual([held]);
  expect(userTurns(host.getState())).toEqual([]);
});

const confirmedUser = (id: string): ChatStateEvent => ({
  type: 'transcript.updated',
  messages: [{ id, role: 'user', content: [{ type: 'text', text: 'again' }] } as TranscriptMessageLike],
});

const failFirst = (clientIds: string[]): ChatStateEvent => ({
  type: 'local.message.failed',
  clientId: clientIds[0]!,
  error: new Error('boom'),
});

// `ids`: the daemon's message ids for the two sends' keys; `clientIds`: their bubbles.
it.each([
  { name: 'its queue row lists the first', events: (ids: string[]) => [rows(ids[0]!)], shown: ['row 1', 'bubble 2'] },
  { name: 'its queue rows list both', events: (ids: string[]) => [rows(...ids)], shown: ['row 1', 'row 2'] },
  {
    name: 'the transcript shows the first and the queue the second',
    events: (ids: string[]) => [confirmedUser(ids[0]!), rows(ids[1]!)],
    shown: ['sent 1', 'row 2'],
  },
  {
    name: 'another client steered the same words',
    events: () => [rows('other')],
    shown: ['row other', 'bubble 1', 'bubble 2'],
  },
  {
    name: 'the first failed: its failure stays in sight',
    events: (ids: string[], clientIds: string[]) => [rows(ids[0]!), failFirst(clientIds)],
    shown: ['row 1', 'bubble 1', 'bubble 2'],
  },
])('shows two steers of the same words once each when $name', async ({ events, shown }) => {
  const rig = makeHost({ running: true });
  await sendChatMessage(rig.host, steered(makeMsg('again')));
  await sendChatMessage(rig.host, steered(makeMsg('again')));
  await flush();
  const ids = await Promise.all(rig.keys().map((key) => keyedMessageId(CHAT, key)));
  const clientIds = Object.keys(rig.host.getState().pendingUserMessages);

  for (const event of events(ids, clientIds)) rig.host.dispatch(event);

  const label = ({ id, metadata }: TranscriptMessageLike) => {
    const mainframe = metadata?.custom?.mainframe as { queued?: boolean; clientId?: string } | undefined;
    if (mainframe?.clientId) return `bubble ${clientIds.indexOf(mainframe.clientId) + 1}`;
    return `${mainframe?.queued ? 'row' : 'sent'} ${ids.indexOf(id!) + 1 || 'other'}`;
  };
  expect(userTurns(rig.host.getState()).map(label)).toEqual(shown);
});

it('sends the same text twice as two messages, each under its own key', async () => {
  const { host, keys } = makeHost();
  await sendChatMessage(host, makeMsg('again'));
  await sendChatMessage(host, makeMsg('again'));
  expect(new Set(keys()).size).toBe(2);
});

function rows(...ids: string[]): ChatStateEvent {
  return { type: 'queued.snapshot', refs: ids.map((id, index) => ref(id, index, { content: 'again', steered: true })) };
}

const notice = {
  description: 'The agent couldn’t steer this message with attachments, so it waits for its next turn.',
};
const steerRefused = {
  code: -31001,
  message: 'refused',
  data: { '_mainframe.dev': { reason: 'The agent is between turns.', neverDelivered: true } },
};

it.each([
  { name: 'lands', outcome: { kind: 'inserted', messageId: 'm1' } as const, toasts: [] },
  {
    name: 'cannot land, so it is queued instead',
    outcome: { kind: 'refused', error: steerRefused } as const,
    toasts: [['Trying again without steering', notice]],
  },
])('steers with attachments; when the steer $name it says so', async ({ outcome, toasts }) => {
  const rig = makeHost({ running: true });

  await sendChatMessage(rig.host, steered(makeMsg('see this', [makeCompleteAttachment('shot.png')])));
  await rig.settle(0, outcome);

  const steer = ['see this', { attachmentIds: ['att-1'], delivery: 'steer' }];
  const held = ['see this', { attachmentIds: ['att-1'] }];
  expect(rig.prompts()).toEqual(outcome.kind === 'inserted' ? [steer] : [steer, held]);
  expect(new Set(rig.keys()).size).toBe(rig.keys().length);
  expect(vi.mocked(mfToast.info).mock.calls).toEqual(toasts);
  if (outcome.kind === 'refused') expect(rig.pending()).toMatchObject({ queueing: true, sendMeta: {} });
});

it.each([
  ['hi', { directoryMissing: true }, 'The working directory is missing.'],
  ['', undefined, 'There is nothing in it to send.'],
])('keeps a draft’s first message (%j) that cannot be sent, with the reason', async (text, chat, reason) => {
  const draft = { text, items: [], attachments: [], references: {} };
  const id = add({ chat: CHAT, draft });
  const { host, prompts } = makeHost({ chat });

  await sendChatMessage(host, { ...makeMsg(text), metadata: outboxMetadata(id) } as unknown as AppendMessage);

  expect(prompts()).toEqual([]);
  expect(getRecord(id)).toMatchObject({ state: 'failed', reason, draft });
  expect(Object.keys(host.getState().pendingUserMessages)).toEqual([]);
});
