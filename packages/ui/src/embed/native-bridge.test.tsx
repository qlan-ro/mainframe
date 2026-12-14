import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@/lib/api/http';
import { installBridge } from './native-bridge';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';

const config = { version: 1, endpoint: 'http://localhost:3000', token: 'fixture', chatId: 'first' };
const publish = vi.fn();

beforeEach(() => {
  window.ReactNativeWebView = { postMessage: (json) => publish(JSON.parse(json)) };
});
afterEach(() => {
  publish.mockReset();
  delete window.ReactNativeWebView;
  delete window.mainframeTranscriptReceive;
});

function fixture(chatId: string, ready: boolean) {
  const state = {
    chatId,
    pendingUserMessages: {},
    messages: ready ? [{}] : [],
    loadState: { type: ready ? 'ready' : 'loading' },
    runState: { type: 'running' },
    interactions: { queued: {}, permissions: { fixture: {} } },
    chatConfig: { status: ready ? 'active' : 'archived' },
  };
  const unsubscribe = vi.fn();
  return {
    state,
    unsubscribe,
    getState: () => state as unknown as ReturnType<AcpChatController['getState']>,
    subscribeState: vi.fn<(changed: () => void) => () => void>(() => unsubscribe),
    cancel: vi.fn(),
    sendMessage: vi.fn(),
    editQueued: vi.fn(),
    cancelQueued: vi.fn().mockResolvedValue(true),
  };
}

const receive = (input: object) => window.mainframeTranscriptReceive!(input);

/** Sends one command and returns what the native side is told about it. */
async function command(fields: object) {
  const sent = { version: 1, requestId: 'test', ...fields };
  await receive(sent);
  const { ok, code, ...envelope } = publish.mock.lastCall![0];
  expect(envelope).toEqual({ version: 1, type: 'result', requestId: sent.requestId });
  return { ok, code };
}

async function openReadyChat() {
  const controller = fixture('first', true);
  installBridge({ init: () => controller, openChat: () => controller });
  expect(await command({ type: 'init', config })).toEqual({ ok: true });
  return controller;
}

it('validates commands before and after init, reports the run state and follows the open chat', async () => {
  const first = fixture('first', false);
  const second = fixture('second', false);
  const init = vi.fn(() => first);
  installBridge({ init, openChat: () => second });

  expect(await command({ type: 'send', text: 'fixture' })).toEqual({ ok: false });
  expect(await command({ type: 'init', config: { ...config, endpoint: 'file:///index.html' } })).toEqual({ ok: false });
  expect(init).not.toHaveBeenCalled();
  expect(await command({ type: 'init', config })).toEqual({ ok: true });
  expect(publish).toHaveBeenCalledWith(
    expect.objectContaining({ type: 'chat-state', runState: 'running', gatePending: true, canSend: false }),
  );

  const published = publish.mock.calls.length;
  first.subscribeState.mock.calls[0]![0]();
  await receive({ type: 'unknown' });
  expect(publish).toHaveBeenCalledTimes(published);

  expect(await command({ type: 'stop' })).toEqual({ ok: true });
  expect(first.cancel).toHaveBeenCalledOnce();
  // A repeated id gets the answer of the first send, so this one needs its own to reach the chat.
  expect(await command({ requestId: 'not-ready', type: 'send', text: 'fixture' })).toEqual({ ok: false });
  expect(first.sendMessage).not.toHaveBeenCalled();

  expect(await command({ type: 'open-chat', chatId: 'second' })).toEqual({ ok: true });
  expect(first.unsubscribe).toHaveBeenCalledOnce();
  expect(publish).toHaveBeenCalledWith(expect.objectContaining({ type: 'chat-state', chatId: 'second' }));
});

it('sends a repeated request once, with its images and steer', async () => {
  const { sendMessage } = await openReadyChat();
  const image = { name: 'fixture.png', mediaType: 'image/png', base64: 'AAAA' };
  const send = { version: 1, requestId: 'send', type: 'send', chatId: 'first', text: '', steer: true, images: [image] };
  await Promise.all([receive(send), receive(send)]);
  await receive(send);
  expect(sendMessage.mock.calls).toEqual([
    [
      expect.objectContaining({
        attachments: [
          expect.objectContaining({
            name: 'fixture.png',
            content: [{ type: 'image', image: 'data:image/png;base64,AAAA' }],
          }),
        ],
        runConfig: { custom: { mainframeSteer: true } },
      }),
      undefined,
      true,
    ],
  ]);
  await command({ ...send, requestId: 'queue', text: 'Follow up', steer: false, images: [] });
  expect(sendMessage).toHaveBeenLastCalledWith(expect.objectContaining({ runConfig: undefined }), undefined, true);
});

it('edits and removes a queued message of the open chat only, and says when it is gone', async () => {
  const { editQueued, cancelQueued } = await openReadyChat();
  const edit = { type: 'edit-queued', messageId: 'queued', text: 'Updated' };
  const remove = { type: 'remove-queued', messageId: 'queued' };
  for (const request of [edit, remove]) {
    expect(await command({ ...request, chatId: 'second' })).toEqual({ ok: false });
  }
  expect(editQueued).not.toHaveBeenCalled();
  expect(cancelQueued).not.toHaveBeenCalled();

  expect(await command({ ...edit, chatId: 'first' })).toEqual({ ok: true });
  expect(editQueued).toHaveBeenCalledWith('queued', 'Updated');
  expect(await command({ ...remove, chatId: 'first' })).toEqual({ ok: true });
  expect(cancelQueued).toHaveBeenCalledWith('queued');

  editQueued.mockRejectedValueOnce(new ApiRequestError('Conflict', [], 409, 'queued_message_gone'));
  expect(await command({ ...edit, chatId: 'first' })).toEqual({ ok: false, code: 'queued_message_gone' });
});

it('answers a refused send with `send_failed` only once the transcript owns the failure', async () => {
  const { state, sendMessage } = await openReadyChat();
  const error = new Error('Thread archived');
  const send = { type: 'send', chatId: 'first', text: 'Check the rain plan' };
  sendMessage.mockImplementationOnce(async () => {
    state.pendingUserMessages = { local: { clientId: 'local', status: 'failed', error } };
    throw error;
  });
  expect(await command({ ...send, requestId: 'send' })).toEqual({ ok: false, code: 'send_failed' });
  sendMessage.mockRejectedValueOnce(error);
  expect(await command({ ...send, requestId: 'other' })).toEqual({ ok: false });
});

it('hands find commands for the open chat to the native find bar handler without a result', async () => {
  const controller = fixture('first', true);
  const find = vi.fn();
  installBridge({ init: () => controller, openChat: () => controller, find });
  expect(await command({ type: 'init', config })).toEqual({ ok: true });
  const published = publish.mock.calls.length;

  await receive({ version: 1, type: 'find', chatId: 'first', action: 'query', query: 'lantern' });
  await receive({ version: 1, type: 'find', chatId: 'other', action: 'next' });
  await receive({ version: 1, type: 'find', chatId: 'first', action: 'jump' });

  expect(find).toHaveBeenCalledOnce();
  expect(find).toHaveBeenCalledWith(expect.objectContaining({ action: 'query', query: 'lantern' }));
  expect(publish).toHaveBeenCalledTimes(published);
});
