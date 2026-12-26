/**
 * The user turns `TranscriptProjector` adds after the confirmed transcript: steers the agent has not
 * picked up yet, then the optimistic sends. Plain queued messages are rows in the composer instead.
 */
import { expect, it } from 'vitest';
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';
import type { TranscriptMessageLike } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import type { MainframeMessageMeta } from '@qlan-ro/mainframe-client-core/transcript/view-model/message-meta';
import {
  createChatThreadState,
  reduceChatThreadState,
  type ChatStateEvent,
  type PendingUserMessage,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { dropUnsent, failUnsent, holdUnsent } from '../../composer/unsent/unsent-store';
import { TranscriptProjector } from '../transcript-projector';

const IMAGE = { name: 'shot.png', mediaType: 'image/png', data: 'aGVsbG8=' };
const FILE = { name: 'notes.md', mediaType: 'text/markdown', data: 'aGVsbG8gd29ybGQ=' };
const IMAGE_PART = { type: 'image', image: 'data:image/png;base64,aGVsbG8=' };

const stateAfter = (...events: ChatStateEvent[]) =>
  events.reduce(reduceChatThreadState, createChatThreadState('chat-1'));
const project = (...events: ChatStateEvent[]) => new TranscriptProjector().projectMessages(stateAfter(...events));

const confirmed = (id: string, role: 'user' | 'assistant'): ChatStateEvent => ({
  type: 'transcript.updated',
  messages: [{ id, role, content: [{ type: 'text', text: id }] } as TranscriptMessageLike],
});
const queue = (...refs: QueuedMessageRef[]): ChatStateEvent => ({ type: 'queued.snapshot', refs });
const queued = (messageId: string, second: number, extra: Partial<QueuedMessageRef> = {}): QueuedMessageRef => ({
  messageId,
  chatId: 'chat-1',
  uuid: `u-${messageId}`,
  content: `text ${messageId}`,
  timestamp: `2026-09-14T00:00:0${second}.000Z`,
  ...extra,
});
const steer = (messageId: string, second: number, extra: Partial<QueuedMessageRef> = {}) =>
  queued(messageId, second, { steered: true, ...extra });
const sending = (clientId: string, createdAt: number, extra: Partial<PendingUserMessage> = {}): ChatStateEvent => ({
  type: 'local.message.queued',
  pending: { clientId, chatId: 'chat-1', text: `text ${clientId}`, createdAt, status: 'pending', ...extra },
});
const failed = (clientId: string, error: unknown): ChatStateEvent => ({
  type: 'local.message.failed',
  clientId,
  error,
  stage: 'send',
});

it('shows steers in the order they were sent, each once, and no plain queued message', () => {
  const shown = project(
    confirmed('m0', 'user'),
    queue(queued('later', 1), steer('m2', 3), steer('m1', 2), steer('m0', 0)),
  );

  expect(shown.map(({ id }) => id)).toEqual(['m0', 'm1', 'm2']);
  for (const turn of shown.slice(1)) {
    expect(turn).toMatchObject({ role: 'user', content: [{ type: 'text', text: `text ${turn.id}` }] });
    expect(turn.metadata.custom.mainframe).toEqual({ queued: true, steered: true });
  }
});

it('shows a steer’s attachments from the local previews, or a placeholder, until it leaves the queue', () => {
  const steered: ChatStateEvent[] = [
    { type: 'local.attachments.queued', previews: { 'att-1': IMAGE } },
    queue(steer('m1', 1, { attachmentIds: ['att-1', 'att-unknown'] })),
  ];
  const [turn] = project(...steered);
  expect(turn!.content).toEqual([{ type: 'text', text: 'text m1' }, IMAGE_PART]);
  expect(turn!.attachments).toMatchObject([{ id: 'att-unknown', name: 'Attachment', type: 'file' }]);

  const notListedYet: ChatStateEvent = { type: 'local.attachments.queued', previews: { 'att-2': FILE } };
  expect(stateAfter(...steered, notListedYet, queue()).queuedAttachmentPreviews).toEqual({ 'att-2': FILE });
});

it('shows the optimistic sends last, oldest first, and one that only queues once it failed', () => {
  const events = [
    confirmed('a1', 'assistant'),
    sending('steer', 2, { sendMeta: { delivery: 'steer' } }),
    sending('plain', 1),
    sending('queues', 3, { queueing: true }),
    queue(steer('m1', 1)),
  ];
  const { messages } = new TranscriptProjector().projectRepository(stateAfter(...events));
  expect(messages.map(({ parentId, message }) => [parentId, message.id])).toEqual([
    [null, 'a1'],
    ['a1', 'm1'],
    ['m1', 'local:plain'],
    ['local:plain', 'local:steer'],
  ]);
  const [plain, steered] = messages.slice(2).map(({ message }) => message);
  expect(plain).toMatchObject({ role: 'user', content: [{ type: 'text', text: 'text plain' }] });
  expect(plain!.metadata.custom.mainframe).toEqual({ pending: true, clientId: 'plain' });
  expect(steered!.metadata.custom.mainframe).toEqual({ pending: true, clientId: 'steer', steered: true });

  const afterFailure = project(...events, failed('queues', new Error('boom')));
  expect(afterFailure.map(({ id }) => id).slice(2)).toEqual(['local:plain', 'local:steer', 'local:queues']);
});

it('shows a pending send’s files from the composer’s bytes, until it fails: a retry sends the text only', () => {
  const pending = sending('p1', 1, { attachments: [IMAGE, FILE] });
  const [turn] = project(pending);
  expect(turn!.content).toEqual([{ type: 'text', text: 'text p1' }, IMAGE_PART]);
  expect(turn!.attachments).toEqual([
    {
      ...{ id: '0:notes.md', type: 'file', name: 'notes.md', contentType: 'text/markdown' },
      content: [],
      status: { type: 'complete' },
    },
  ]);
  expect(turn!.metadata.custom.mainframe).toMatchObject({
    attachmentPreviews: [
      { id: '0:notes.md', name: 'notes.md', kind: 'file', sizeBytes: 11, mediaType: 'text/markdown' },
    ],
  });

  const [afterFailure] = project(pending, failed('p1', new Error('boom')));
  expect(afterFailure!.content).toEqual([{ type: 'text', text: 'text p1' }]);
  expect(afterFailure!.attachments).toEqual([]);
});

it.each<[string, ChatStateEvent[]]>([
  ['a pending send', [sending('p1', 1, { attachments: [FILE, { ...FILE, data: 'aGVsbG8=' }] })]],
  [
    'a steer',
    [
      { type: 'local.attachments.queued', previews: { 'att-1': FILE, 'att-2': { ...FILE, data: 'aGVsbG8=' } } },
      queue(steer('m1', 1, { attachmentIds: ['att-1', 'att-2'] })),
    ],
  ],
])('tells two files with one name apart in %s, each with its own size', (_turn, events) => {
  const read = () => {
    const [turn] = project(...events);
    const { attachmentPreviews } = turn!.metadata.custom.mainframe as MainframeMessageMeta;
    return turn!.attachments!.map(({ id, name }) => {
      const preview = attachmentPreviews!.find((candidate) => candidate.id === id);
      return { id, name, size: preview?.sizeBytes };
    });
  };
  const files = read();
  expect(files).toMatchObject([
    { name: 'notes.md', size: 11 },
    { name: 'notes.md', size: 5 },
  ]);
  expect(new Set(files.map(({ id }) => id)).size).toBe(2);
  expect(read()).toEqual(files);
});

it('shows an image the daemon keeps as a file as a file from the start', () => {
  const svg = { name: 'logo.svg', mediaType: 'image/svg+xml', data: 'aGVsbG8=' };
  const [turn] = project(sending('p1', 1, { attachments: [svg] }));
  expect(turn!.content).toEqual([{ type: 'text', text: 'text p1' }]);
  expect(turn!.attachments).toMatchObject([{ name: 'logo.svg', type: 'file', contentType: 'image/svg+xml' }]);
});

const NOT_AUTHORIZED = 'Not authorized on this daemon. Re-pair it from the daemon menu, then send again.';
const httpError = (status: number) => Object.assign(new Error('raw'), { status });
const refusal = (failure: object) => ({
  code: -32002,
  message: 'session unavailable: raw',
  data: { '_mainframe.dev': failure },
});
const TOO_LARGE = '"shot.png" is too large. Max file size is 5MB.';
const ARCHIVED = 'This chat’s Codex thread is archived in Codex.';

it.each<[string, unknown, string, { restored?: boolean; remedy?: string }?]>([
  ['a 401', httpError(401), NOT_AUTHORIZED],
  ['a 403', httpError(403), NOT_AUTHORIZED],
  [
    'a 401 with the files back in the composer',
    httpError(401),
    `${NOT_AUTHORIZED} Your attachments are back in the composer.`,
    { restored: true },
  ],
  ['a 413', httpError(413), 'The attachment is too large. The daemon accepts files up to 5MB.', { restored: true }],
  ['the composer’s own size check', new Error(TOO_LARGE), TOO_LARGE, { restored: true }],
  ['no network', new TypeError('Failed to fetch'), 'The daemon is unreachable. Check the connection, then send again.'],
  ['any other error', new Error('boom'), 'boom'],
  ['no error at all', undefined, 'Failed to send'],
  [
    'a refusal with a remedy',
    refusal({ reason: ARCHIVED, remedy: 'unarchive_native_session' }),
    ARCHIVED,
    { remedy: 'unarchive_native_session' },
  ],
  ['a refusal without one', refusal({ reason: 'boom' }), 'boom'],
])('says why a send failed: %s', (_why, error, sentence, { restored = false, remedy } = {}) => {
  const events = [sending('p1', 1), failed('p1', error)];
  if (restored) events.push({ type: 'local.message.attachments_restored', clientId: 'p1' });
  const [turn] = project(...events);
  expect(turn!.metadata.custom.mainframe).toEqual({
    ...{ pending: true, clientId: 'p1', error: sentence },
    ...{ remedy, attachmentsRestored: restored },
  });
});

it('drops a failed send from the transcript only once the message box says it failed', () => {
  const draft = { text: 'text p1', items: [], attachments: [], references: {} };
  const unsentId = holdUnsent({ threadId: 'chat-1', draft, sent: [] });
  const events = [sending('p1', 1, { unsentId }), sending('p2', 2), failed('p1', 'no'), failed('p2', 'no')];
  expect(project(...events).map(({ id }) => id)).toEqual(['local:p1', 'local:p2']);
  failUnsent(unsentId, new Error('no'));
  expect(project(...events).map(({ id }) => id)).toEqual(['local:p2']);
  dropUnsent(unsentId);
  expect(project(...events).map(({ id }) => id)).toEqual(['local:p1', 'local:p2']);
});
