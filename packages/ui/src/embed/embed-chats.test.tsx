/** The phone opens chat A, sends, opens B and comes back to A while the send's outcome is still on its way. */
import { resetOutbox } from '@/features/chat/outbox/__tests__/outbox-kit';
import { AssistantRuntimeProvider, ThreadPrimitive } from '@assistant-ui/react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PROMPT_REFUSED } from '@qlan-ro/mainframe-types';

vi.mock('@/lib/api/attachments', () => ({ uploadAttachments: vi.fn() }));
vi.mock('@/lib/api/chats', () => ({
  cancelQueuedMessage: vi.fn().mockResolvedValue('cancelled'),
  getChat: vi.fn(),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/daemon/acp-clients', () => {
  const none = { get: () => undefined, subscribe: () => () => {} };
  return { getAcpFacadeClient: () => ({ commands: none, config: none }) };
});

import { uploadAttachments } from '@/lib/api/attachments';
import { getChat } from '@/lib/api/chats';
import { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { keyedMessageId } from '@/features/chat/controller/keyed-message-id';
import { projectChatThreadMessages } from '@/features/chat/controller/project-messages';
import { UserMessage } from '@/features/chat/messages/UserMessage';
import { useChatThreadRuntime } from '@/features/chat/runtime/use-chat-thread-runtime';
import { TooltipProvider } from '@/components/ui/tooltip';
import { deferred } from '@/features/chat/controller/__tests__/acp-plane-kit';
import {
  PORT,
  SESSION_CWD,
  flushMicrotasks,
  makeChat,
  makeFakeAcpClient,
  makeFakeWs,
  userMessageUpdate,
  type FakeAcpClient,
} from '@/features/chat/controller/__tests__/acp-test-kit';
import { embedChats } from './embed-chats';
import { installBridge } from './native-bridge';

const config = { version: 1, endpoint: 'http://localhost:3000', token: 'fixture', chatId: 'A' };
const image = { name: 'plan.png', mediaType: 'image/png', base64: 'aGVsbG8=' };
let acp: FakeAcpClient;
let shown: AcpChatController | undefined;
let created: AcpChatController[];
let sequence = 0;
const reported = new Map<string, Array<{ id: string; key: string; state: string }>>();

/** Like the page: one connection for every chat, and the open chat's view marks it active. */
function startPage() {
  acp = makeFakeAcpClient();
  const ws = makeFakeWs();
  created = [];
  const chats = embedChats(
    (chatId) => {
      const controller = new AcpChatController(
        chatId,
        PORT,
        ws.fakeClient,
        () => acp,
        async () => SESSION_CWD,
      );
      created.push(controller);
      return controller;
    },
    (controller) => {
      shown?.setActive(false);
      controller.setActive(true);
      shown = controller;
    },
  );
  installBridge({ init: (initial) => chats.open(initial.chatId), openChat: chats.open });
}

async function command(fields: object) {
  const results: Array<{ ok: boolean; code?: string; unsettled?: object }> = [];
  window.ReactNativeWebView = {
    postMessage: (json) => {
      const event = JSON.parse(json);
      if (event.type === 'result') results.push(event);
      if (event.type === 'sends') reported.set(event.chatId, event.sends);
    },
  };
  await window.mainframeTranscriptReceive!({
    version: 1,
    requestId: String(++sequence),
    key: `key-${sequence}`,
    ...fields,
  });
  await flushMicrotasks();
  return results[results.length - 1];
}

const open = (chatId: string) => command({ type: 'open-chat', chatId });
const failedBubble = (controller: AcpChatController) =>
  projectChatThreadMessages(controller.getState())
    .map((message) => message.metadata?.custom?.mainframe as { error?: string } | undefined)
    .find((mainframe) => mainframe?.error !== undefined);

/** The page's transcript, as far as the user's own messages go. */
function Page({ controller }: { controller: AcpChatController }) {
  return (
    <AssistantRuntimeProvider runtime={useChatThreadRuntime(controller, PORT, { active: true })}>
      <TooltipProvider>
        <ThreadPrimitive.Messages components={{ UserMessage, AssistantMessage: () => null }} />
      </TooltipProvider>
    </AssistantRuntimeProvider>
  );
}
const press = async (name: string) => {
  await act(async () => fireEvent.click(screen.getByRole('button', { name })));
  await act(flushMicrotasks);
};

beforeEach(async () => {
  resetOutbox();
  vi.clearAllMocks();
  reported.clear();
  vi.mocked(getChat).mockImplementation(async (_port, id) => makeChat({ id }));
  vi.mocked(uploadAttachments).mockResolvedValue(['att-1']);
  shown = undefined;
  startPage();
  expect(await command({ type: 'init', config })).toMatchObject({ ok: true });
});
afterEach(() => {
  delete window.ReactNativeWebView;
  delete window.mainframeTranscriptReceive;
});

it.each([
  ['while B is open', false],
  ['after A is open again', true],
])('a refusal that comes %s shows on A with Retry, which sends the same prompt once', async (_name, backFirst) => {
  expect(await command({ type: 'send', chatId: 'A', text: 'ship it', images: [image] })).toMatchObject({ ok: true });
  const [chatA] = created;
  expect(await open('B')).toMatchObject({ ok: true });
  if (backFirst) await open('A');
  acp.promptCalls[0]!.refuse({ code: PROMPT_REFUSED, message: 'Refused' });
  await flushMicrotasks();
  if (!backFirst) await open('A');

  expect(shown).toBe(chatA);
  expect(created).toHaveLength(2);
  expect(failedBubble(chatA!)).toBeDefined();
  render(<Page controller={chatA!} />);
  await press('Retry');

  const [first, retried] = acp.promptCalls.map(({ request }) => request);
  expect(retried).toEqual(first);
  expect(first).toMatchObject({ sessionId: 'A', _meta: { '_mainframe.dev': { attachmentIds: ['att-1'] } } });
  expect(acp.promptCalls).toHaveLength(2);
  expect(uploadAttachments).toHaveBeenCalledOnce();
});

it('Remove takes a failed message off the page, and the phone’s copy goes with it', async () => {
  await command({ type: 'send', key: 'gone', chatId: 'A', text: 'ship it' });
  acp.promptCalls[0]!.refuse({ code: PROMPT_REFUSED, message: 'Refused' });
  await flushMicrotasks();
  expect(reported.get('A')).toMatchObject([{ id: 'gone' }]);
  render(<Page controller={created[0]!} />);
  expect(screen.getByText('ship it')).toBeVisible();
  await press('Remove');
  expect(screen.queryByText('ship it')).toBeNull();
  expect(reported.get('A')).toEqual([]);
});

it('a connection lost under the send keeps A, unconfirmed, until the user reopens it', async () => {
  await command({ type: 'send', chatId: 'A', text: 'ship it' });
  const [chatA] = created;
  await open('B');
  acp.promptCalls[0]!.refuse({ message: 'socket closed' });
  await flushMicrotasks();

  expect(acp.detachCalls).toEqual(['A']);
  await open('A');
  expect(shown).toBe(chatA);
  expect(failedBubble(chatA!)).toMatchObject({ deliveryUnknown: true });
});

it('a success that comes while B is open reconciles A, which then goes', async () => {
  await command({ type: 'send', chatId: 'A', text: 'ship it' });
  const [chatA] = created;
  await open('B');
  expect(acp.detachCalls).toEqual([]);

  acp.promptCalls[0]!.insert('m-1');
  acp.emitUpdate('A', userMessageUpdate('m-1', 'ship it'));
  await flushMicrotasks();

  expect(chatA!.getState().pendingUserMessages).toEqual({});
  expect(acp.detachCalls).toEqual(['A']);
  await open('A');
  expect(shown).not.toBe(chatA);
  expect(created).toHaveLength(3);
});

it('a chat with nothing on its way goes as soon as another opens', async () => {
  const [chatA] = created;
  await open('B');
  await open('A');

  expect(acp.detachCalls).toEqual(['A', 'B']);
  expect(shown).not.toBe(chatA);
  expect(created).toHaveLength(3);
});

it('a photo still uploading goes out on A while B is open, and its repeat gets its own answer', async () => {
  const upload = deferred<string[]>();
  vi.mocked(uploadAttachments).mockReturnValueOnce(upload.promise);
  const send = { requestId: 'upload', type: 'send', chatId: 'A', text: 'ship it', images: [image] };
  const sent = command(send);
  await open('B');
  expect(await command({ type: 'send', chatId: 'B', text: 'meanwhile' })).toMatchObject({ ok: true });
  upload.resolve(['att-1']);
  await sent;

  expect(await command(send)).toMatchObject({ ok: true });
  expect(acp.promptCalls.map(({ request }) => request.sessionId)).toEqual(['B', 'A']);
  expect(uploadAttachments).toHaveBeenCalledOnce();
});

it('reports a retry that goes through on A while B is open', async () => {
  await command({ type: 'send', key: 'first-key', chatId: 'A', text: 'ship it' });
  const [chatA] = created;
  acp.promptCalls[0]!.refuse({ code: PROMPT_REFUSED, message: 'Refused' });
  await flushMicrotasks();
  expect(reported.get('A')).toMatchObject([{ id: 'first-key', state: 'unknown' }]);
  await chatA!.retryMessage('first-key');
  await open('B');
  expect(reported.get('A')).toEqual([{ id: 'first-key', key: 'first-key', state: 'sending' }]);

  acp.promptCalls[1]!.insert('m-1');
  await flushMicrotasks();
  expect(reported.get('A')).toEqual([]);
});

it('reports a refused steer under the key it is queued with instead', async () => {
  acp.emitUpdate('A', { sessionUpdate: 'state_update', state: 'running' });
  await command({ type: 'send', key: 'first-key', chatId: 'A', text: 'ship it', steer: true });
  acp.promptCalls[0]!.refuse({
    code: PROMPT_REFUSED,
    message: 'Refused',
    data: { '_mainframe.dev': { reason: 'Busy', neverDelivered: true } },
  });
  await flushMicrotasks();
  const { idempotencyKey } = acp.promptCalls[1]!.request;
  expect(idempotencyKey).not.toBe('first-key');
  expect(reported.get('A')).toEqual([{ id: 'first-key', key: idempotencyKey, state: 'sending' }]);
});

it('answers a send with its message while it is not settled, whether it went out or failed first', async () => {
  const unsettled = (id: string, state: string) => ({ unsettled: { id, key: id, state } });
  const send = { type: 'send', chatId: 'A', text: 'ship it', images: [image] };
  expect(await command({ ...send, key: 'written' })).toMatchObject({ ok: true, ...unsettled('written', 'sending') });
  vi.mocked(uploadAttachments).mockRejectedValueOnce(new Error('offline'));
  expect(await command({ ...send, key: 'unsent' })).toMatchObject({
    ok: false,
    code: 'send_failed',
    ...unsettled('unsent', 'refused'),
  });
  expect(reported.get('A')?.map(({ id }) => id)).toEqual(['written', 'unsent']);
});

it('settles an unconfirmed message once the user removes it from the queue', async () => {
  await command({ type: 'send', key: 'lost', chatId: 'A', text: 'ship it' });
  acp.promptCalls[0]!.refuse({ message: 'socket closed' });
  const messageId = await keyedMessageId('A', 'lost');
  acp.emitQueueState('A', [
    { chatId: 'A', messageId, uuid: 'u1', content: 'ship it', timestamp: '2026-01-01T00:00:00.000Z' },
  ]);
  await flushMicrotasks();
  expect(reported.get('A')).toMatchObject([{ id: 'lost', state: 'queued' }]);
  expect(await command({ type: 'remove-queued', chatId: 'A', messageId })).toMatchObject({ ok: true });
  expect(reported.get('A')).toEqual([]);
});

it('takes the Retry off an unconfirmed message once the conversation shows it', async () => {
  await command({ type: 'send', key: 'lost', chatId: 'A', text: 'ship it' });
  acp.promptCalls[0]!.refuse({ message: 'socket closed' });
  await flushMicrotasks();
  render(<Page controller={created[0]!} />);
  expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible();

  const containerId = await keyedMessageId('A', 'lost');
  const _meta = { '_mainframe.dev': { containerId } };
  await act(async () => {
    acp.emitUpdate('A', { ...userMessageUpdate(`message:0:top:${containerId}`, 'ship it'), _meta } as never);
    await flushMicrotasks();
  });
  await vi.waitFor(() => expect(screen.getAllByText('ship it')).toHaveLength(1));
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  expect(reported.get('A')).toEqual([]);
});
