/** Every way to send, over the real composers, controllers and outbox. Only the daemon and the storage are fakes. */
import {
  aui,
  facade,
  flush,
  mount,
  openDraft,
  PORT,
  region,
  send,
  SETUP,
  text,
  type,
} from '@/features/sessions/runtime/__tests__/sessions-runtime-fixture';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import type { FakePromptCall } from '@/features/chat/controller/__tests__/fake-acp-prompts';
import { makeFakeAcpClient, type FakeAcpClient } from '@/features/chat/controller/__tests__/acp-test-kit';
import { keyedMessageId } from '@/features/chat/controller/keyed-message-id';
import { useSendReview } from '@/features/editor/inline-comments/use-send-review';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { patchDraftConfig } from '@/features/sessions/runtime/draft-config';
import { getAttachment } from '@/lib/api/attachments';
import { listChats, queuedMessageStatus } from '@/lib/api/chats';
import { PROMPT_REFUSED, type Chat } from '@qlan-ro/mainframe-types';
import { PromptConnectionLost } from '@qlan-ro/mainframe-client-core';
import { takeStash } from '@/features/chat/runtime/draft-stash';
import { startReconciling } from '../reconcile';
import type { OutboxRecord } from '../record';
import { openOutbox, useOutbox } from '../outbox';
import { hold } from './outbox-kit';

export const WORDS = 'water the ferns';
const FILE = 'plan.txt';
const REFUSED = {
  code: PROMPT_REFUSED,
  message: 'Refused',
  data: { '_mainframe.dev': { reason: 'The agent is busy.', neverDelivered: true } },
};
const WITHDRAWN = { code: -32800, message: 'Cancelled', data: { '_mainframe.dev': { withdrawn: 'session_cancel' } } };

export interface Sent {
  /** The chat it was sent in. */
  chat: string;
  surface: 'main' | 'side chat';
  files: boolean;
}

/** The daemon: what it was asked, and the messages it has. */
export let acp: FakeAcpClient;
let answered: Set<FakePromptCall>;
let has: { chat: string; key: string; text: string; files: number }[];

const about = ({ text: words }: FakePromptCall) => words.includes(WORDS);
export const unanswered = () => acp.promptCalls.filter((call) => about(call) && !answered.has(call));
const last = () => unanswered()[unanswered().length - 1]!;

async function answer(call: FakePromptCall, reply: (call: FakePromptCall) => void) {
  answered.add(call);
  await act(async () => reply(call));
  await flush();
}
function insert(call: FakePromptCall) {
  const { sessionId: chat, _meta } = call.request;
  const key = call.request.idempotencyKey ?? '';
  const { attachmentIds = [] } = (_meta?.['_mainframe.dev'] ?? {}) as { attachmentIds?: string[] };
  has.push({ chat, key, text: call.text, files: attachmentIds.length });
}
export const accept = () =>
  answer(last(), (call) => {
    insert(call);
    call.insert(`message:0:top:${has.length}`);
  });
/** Until the app has nothing left to try: a refused steer waits for the next turn instead. */
export async function refuse() {
  while (unanswered().length > 0) await answer(last(), (call) => call.refuse(REFUSED));
}
/** The prompt went in; its answer did not come back. */
export const loseReply = () =>
  answer(last(), (call) => {
    insert(call);
    call.refuse(new PromptConnectionLost());
  });

let stopReconciling = () => {};
export function startDaemon() {
  // What an earlier test left in the side chat's box.
  takeStash('side-1');
  acp = makeFakeAcpClient({ capabilities: { queuedPrompts: true } });
  facade.current = Object.assign(acp, { commands: undefined, config: undefined });
  answered = new Set();
  has = [];
  vi.mocked(getAttachment).mockResolvedValue({ name: FILE, data: 'YQ==', mediaType: 'text/plain' } as never);
  vi.mocked(queuedMessageStatus).mockImplementation(async (_port, chat, id) => {
    const ids = await Promise.all(has.filter((one) => one.chat === chat).map((one) => keyedMessageId(chat, one.key)));
    return { state: ids.includes(id) ? 'delivered' : 'not_found' };
  });
  stopReconciling = startReconciling(PORT);
}
export const stopDaemon = () => stopReconciling();

/** The app is closed and started again, with `sent`'s chat on screen. */
export async function restart(sent: Sent) {
  cleanup();
  stopReconciling();
  chatControllerRegistry.disposeAll();
  vi.mocked(listChats).mockResolvedValue([{ id: sent.chat, projectId: 'p1', title: 'Chat' } as Chat]);
  await openOutbox();
  stopReconciling = startReconciling(PORT);
  const { showChat } = show();
  await openDraft();
  await showChat(sent.surface === 'side chat' ? '' : sent.chat);
  await flush();
}

// ── Where it is ──────────────────────────────────────────────────────────────

const filesOf = ({ message, draft }: OutboxRecord) =>
  message?.attachmentIds?.length ?? message?.attachments?.length ?? draft?.attachments.length ?? 0;
const boxes = () =>
  ['side chat', 'tab'].flatMap((name) => {
    const within_ = screen.queryByRole('region', { name });
    const field = within_ && region(name).queryByTestId('chat-composer-input');
    if (!field) return [];
    const files = region(name).queryAllByTestId('composer-attachment-tile').length;
    return [{ where: `box:${name}`, text: (field as HTMLTextAreaElement).value, files }];
  });

/** Every place that has the words, and how many files stand with them. One a box holds whole is there, not in its record. */
export function places() {
  const main = { where: 'box:main', text: text(), files: aui().composer.getState().attachments.length };
  const records = useOutbox
    .getState()
    .records.flatMap((record) =>
      record.state === 'placed'
        ? []
        : [{ where: record.state, text: record.message?.text ?? record.draft?.text ?? '', files: filesOf(record) }],
    );
  const daemon = has.map((one) => ({ where: 'daemon', text: one.text, files: one.files }));
  return [main, ...boxes(), ...records, ...daemon]
    .filter((place) => place.text.includes(WORDS))
    .map(({ where, files }) => ({ where, files }));
}

// ── The ways to send ─────────────────────────────────────────────────────────

let review: ReturnType<typeof useSendReview>;
function Reviewer() {
  review = useSendReview();
  return null;
}
export const show = () => mount(<Reviewer />);

const attach = () =>
  act(async () => {
    await aui().composer.addAttachment({
      id: 'plan',
      type: 'document',
      name: FILE,
      contentType: 'text/plain',
      content: [{ type: 'text', text: 'data:text/plain;base64,YQ==' }],
    });
  });
async function write(words = WORDS) {
  await type(words);
  await attach();
}

const chatOf = (thread: string) => chatControllerRegistry.get(thread)!.getDaemonId()!;
/** A chat with a message in it, on screen. */
export async function openChat(running = false): Promise<string> {
  show();
  const thread = await openDraft();
  await type('hello');
  await send();
  const hello = acp.promptCalls[0]!;
  await act(async () => hello.insert('message:0:top:hello'));
  const chat = chatOf(thread);
  await flush();
  for (const state of running ? (['running'] as const) : (['running', 'idle'] as const)) {
    act(() => acp.emitUpdate(chat, { sessionUpdate: 'state_update', state }));
  }
  await waitFor(() => {
    const { type: run } = chatControllerRegistry.get(chat)!.getState().runState;
    if (run !== (running ? 'running' : 'idle')) throw new Error(`The turn is ${run}.`);
  });
  return chat;
}
const main = (chat: string, files = true): Sent => ({ chat, surface: 'main', files });

async function sendFromSideChat(): Promise<Sent> {
  const { showChat } = show();
  await openDraft();
  await showChat('');
  const field = region('side chat').getByTestId('chat-composer-input');
  fireEvent.change(field, { target: { value: WORDS } });
  const files = [new File(['a'], FILE, { type: 'text/plain' })];
  await act(async () =>
    fireEvent.paste(field, { clipboardData: { files, items: [], types: ['Files'], getData: () => '' } }),
  );
  await waitFor(() => region('side chat').getByTestId('composer-attachment-tile'));
  await flush();
  await act(async () => fireEvent.click(region('side chat').getByTestId('chat-composer-send')));
  await flush();
  return { chat: 'side-1', surface: 'side chat', files: true };
}

async function sendTask(): Promise<Sent> {
  show();
  const thread = await openDraft();
  const task = { title: 'Ferns', prompt: 'Work on the ferns' };
  act(() => patchDraftConfig(thread, { ...SETUP, taskKey: 'issue:p1:i1', task }));
  await write();
  await send();
  return main(chatOf(thread));
}

async function press(testId: string) {
  await act(async () => fireEvent.click(region('main').getByTestId(testId)));
  await flush();
}

export async function sendReview() {
  const items = [{ startLine: 1, endLine: 1, lineContent: 'const x', comment: WORDS }];
  const outcome = await act(() => review([{ filePath: 'src/a.ts', items }]));
  await flush();
  return outcome;
}

export const WAYS: Readonly<Record<string, () => Promise<Sent>>> = {
  'a normal message': async () => {
    const chat = await openChat();
    await write();
    await send();
    return main(chat);
  },
  'the first message': async () => {
    show();
    const thread = await openDraft();
    await write();
    await send();
    return main(chatOf(thread));
  },
  'a side chat': sendFromSideChat,
  'a queued message': async () => {
    const chat = await openChat(true);
    await write();
    await send();
    return main(chat);
  },
  'a steer': async () => {
    const chat = await openChat(true);
    await write();
    await send('steer');
    return main(chat);
  },
  'a held row': async () => {
    const chat = await openChat();
    const row = { messageId: 'held-1', content: WORDS, attachmentIds: ['up-0'], timestamp: '2026-12-20T10:00:01.000Z' };
    act(() => void hold(chat, row, { refused: 'the session is not running.' }));
    await press('chat-queued-send-now');
    return main(chat);
  },
  'a message a Stop gave back': async () => {
    const chat = await openChat(true);
    await write();
    await send();
    await act(async () => chatControllerRegistry.get(chat)!.cancel());
    await answer(last(), (call) => call.refuse(WITHDRAWN));
    await waitFor(() => {
      if (!text().includes(WORDS)) throw new Error('not in the box yet');
    });
    await flush();
    await send();
    return main(chat);
  },
  'review notes': async () => {
    const chat = await openChat();
    await sendReview();
    return main(chat, false);
  },
  'a slash command': async () => {
    const chat = await openChat();
    await write(`/compact ${WORDS}`);
    await send();
    return main(chat);
  },
  'a task': sendTask,
  'a retry': async () => {
    const chat = await openChat();
    await write();
    await send();
    await answer(last(), (call) => call.refuse(REFUSED));
    await press('composer-unsent-retry');
    return main(chat);
  },
};
