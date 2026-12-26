import type { ReactNode } from 'react';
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
  switchTo,
  text,
  type,
} from '@/features/sessions/runtime/__tests__/sessions-runtime-fixture';
import { act, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import type { FakePromptCall } from '@/features/chat/controller/__tests__/fake-acp-prompts';
import { makeFakeAcpClient, type FakeAcpClient } from '@/features/chat/controller/__tests__/acp-test-kit';
import { keyedMessageId } from '@/features/chat/controller/keyed-message-id';
import { useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { patchDraftConfig } from '@/features/sessions/runtime/draft-config';
import { getAttachment } from '@/lib/api/attachments';
import { listChats, queuedMessageStatus } from '@/lib/api/chats';
import { PROMPT_REFUSED, type Chat, type QueuedMessageRef } from '@qlan-ro/mainframe-types';
import { PromptConnectionLost } from '@qlan-ro/mainframe-client-core';
import { takeStash } from '@/features/chat/runtime/draft-stash';
import { startReconciling } from '../reconcile';
import { restartOutbox as openOutbox } from '@/features/chat/outbox/__tests__/outbox-kit';

import { has, places, shown, WORDS } from './message-places';
import { hold } from './outbox-kit';

export { places, WORDS };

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
  has.length = 0;
  vi.mocked(getAttachment).mockResolvedValue({ name: FILE, data: 'YQ==', mediaType: 'text/plain' } as never);
  vi.mocked(queuedMessageStatus).mockImplementation(async (_port, chat, id) => {
    const ids = await Promise.all(has.filter((one) => one.chat === chat).map((one) => keyedMessageId(chat, one.key)));
    return { state: ids.includes(id) ? 'delivered' : 'not_found' };
  });
  stopReconciling = startReconciling(PORT);
}
export const stopDaemon = () => stopReconciling();

/** What the daemon lists for a prompt it has not given to the agent yet. */
export async function queue(call: FakePromptCall): Promise<QueuedMessageRef> {
  const { sessionId: chatId, idempotencyKey } = call.request;
  const messageId = await keyedMessageId(chatId, idempotencyKey ?? '');
  return { messageId, chatId, uuid: 'u', content: call.text, timestamp: new Date().toISOString() };
}

/** The app is closed and started again while the daemon keeps `ref` in its queue. */
export async function restartWithQueue(chat: string, ref: QueuedMessageRef) {
  cleanup();
  stopReconciling();
  chatControllerRegistry.disposeAll();
  vi.mocked(listChats).mockResolvedValue([{ id: chat, projectId: 'p1', title: 'Chat' } as Chat]);
  vi.mocked(queuedMessageStatus).mockResolvedValue({ state: 'queued', message: ref } as never);
  useDraftContent.setState({ byThread: {} });
  await openOutbox();
  stopReconciling = startReconciling(PORT);
  show();
  await flush();
  await switchTo(chat);
  await act(async () => acp.emitQueueState(chat, [ref]));
  await flush();
}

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
  shown.tab = sent.surface === 'side chat' ? '' : sent.chat;
  await showChat(shown.tab);
  await flush();
}

// ── The ways to send ─────────────────────────────────────────────────────────

export const show = (extra?: ReactNode) => mount(extra);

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
export async function openChat(running = false, extra?: ReactNode): Promise<string> {
  show(extra);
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

const SOURCE = 'const w = 0;\nconst x = 1;\n';
export const COMMENT = {
  ...{ kind: 'code' as const, filePath: 'src/a.ts', startLine: 2, endLine: 2, lineContent: 'const x = 1;' },
  ...{ note: WORDS, anchor: { source: SOURCE, startLine: 2, endLine: 2 } },
};
/** On its line and in the message, as the editor adds it. */
export const comment = () =>
  act(async () => useDraftContent.getState().add(aui().threads.getState().mainThreadId, [COMMENT]));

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
  'comments on code': async () => {
    const chat = await openChat();
    await comment();
    await attach();
    await send();
    return main(chat);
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
