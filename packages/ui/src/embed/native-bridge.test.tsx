import { afterEach, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@/lib/api/http';
import { installBridge } from './native-bridge';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';

const config = { version: 1, endpoint: 'http://localhost:3000', token: 'fixture', chatId: 'first' };

afterEach(() => {
  delete window.ReactNativeWebView;
  delete window.mainframeTranscriptReceive;
});

function fixture(chatId: string, ready = false) {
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
  const subscribeState = vi.fn<(publish: () => void) => () => void>(() => unsubscribe);
  const cancel = vi.fn();
  const sendMessage = vi.fn();
  const controller = {
    getState: () => state as unknown as ReturnType<AcpChatController['getState']>,
    subscribeState,
    cancel,
    sendMessage,
    editQueued: vi.fn(),
    cancelQueued: vi.fn().mockResolvedValue(true),
  };
  return { controller, subscribeState, unsubscribe, cancel, sendMessage };
}

it('validates prewarm commands, reports gated runs and switches subscriptions', async () => {
  const first = fixture('first');
  const second = fixture('second');
  const publish = vi.fn();
  window.ReactNativeWebView = { postMessage: (json) => publish(JSON.parse(json)) };
  const init = vi.fn(() => first.controller);
  installBridge({ init, openChat: () => second.controller });

  const receive = window.mainframeTranscriptReceive!;
  async function command(fields: object, ok: boolean) {
    await receive({ version: 1, requestId: 'test', ...fields });
    expect(publish).toHaveBeenLastCalledWith({ version: 1, type: 'result', requestId: 'test', ok });
  }
  await command({ type: 'send', text: 'fixture' }, false);
  await command({ type: 'init', config: { ...config, endpoint: 'file:///index.html' } }, false);
  expect(init).not.toHaveBeenCalled();
  await command({ type: 'init', config }, true);
  expect(publish).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'chat-state',
      runState: 'running',
      gatePending: true,
      canSend: false,
    }),
  );
  const count = publish.mock.calls.length;
  first.subscribeState.mock.calls[0]![0]();
  await receive({ type: 'unknown' });
  expect(publish).toHaveBeenCalledTimes(count);
  await command({ type: 'stop' }, true);
  expect(first.cancel).toHaveBeenCalledOnce();
  await command({ type: 'send', text: 'fixture' }, false);
  expect(first.sendMessage).not.toHaveBeenCalled();
  await command({ type: 'open-chat', chatId: 'second' }, true);
  expect(first.unsubscribe).toHaveBeenCalledOnce();
  expect(publish).toHaveBeenCalledWith(expect.objectContaining({ type: 'chat-state', chatId: 'second' }));
});

it('sends image-only steers and guards queued edits against the wrong chat', async () => {
  const { controller, sendMessage } = fixture('first', true);
  installBridge({ init: () => controller, openChat: () => controller });
  const receive = window.mainframeTranscriptReceive!;
  await receive({ version: 1, requestId: 'init', type: 'init', config });
  const send = {
    version: 1,
    requestId: 'send',
    type: 'send',
    chatId: 'first',
    text: '',
    steer: true,
    images: [{ name: 'fixture.png', mediaType: 'image/png', base64: 'AAAA' }],
  };
  await Promise.all([receive(send), receive(send)]);
  await receive(send);
  expect(sendMessage).toHaveBeenCalledOnce();
  expect(sendMessage).toHaveBeenCalledWith(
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
  );
  const edit = { version: 1, requestId: 'edit', type: 'edit-queued', messageId: 'queued', text: 'Updated' };
  await receive({ ...edit, chatId: 'second' });
  expect(controller.editQueued).not.toHaveBeenCalled();
  await receive({ ...edit, chatId: 'first' });
  expect(controller.editQueued).toHaveBeenCalledWith('queued', 'Updated');
  const publish = vi.fn();
  window.ReactNativeWebView = { postMessage: (json) => publish(JSON.parse(json)) };
  controller.editQueued.mockRejectedValueOnce(new ApiRequestError('Conflict', [], 409, 'queued_message_gone'));
  await receive({ ...edit, chatId: 'first' });
  expect(publish).toHaveBeenLastCalledWith({
    version: 1,
    type: 'result',
    requestId: 'edit',
    ok: false,
    code: 'queued_message_gone',
  });
  const remove = { version: 1, requestId: 'remove', type: 'remove-queued', messageId: 'queued' };
  await receive({ ...remove, chatId: 'second' });
  expect(controller.cancelQueued).not.toHaveBeenCalled();
  await receive({ ...remove, chatId: 'first' });
  expect(controller.cancelQueued).toHaveBeenCalledWith('queued');
  await receive({ ...send, requestId: 'queue', text: 'Follow up', steer: false, images: [] });
  expect(sendMessage).toHaveBeenLastCalledWith(expect.objectContaining({ runConfig: undefined }), undefined, true);
});

it('acknowledges a refused send only after the transcript owns the failure', async () => {
  const { controller, sendMessage } = fixture('first', true);
  const postMessage = vi.fn();
  window.ReactNativeWebView = { postMessage };
  const error = new Error('Thread archived');
  sendMessage
    .mockImplementationOnce(async () => {
      Object.assign(controller.getState(), {
        pendingUserMessages: { local: { clientId: 'local', status: 'failed', error } },
      });
      throw error;
    })
    .mockRejectedValueOnce(error);
  installBridge({ init: () => controller, openChat: () => controller });
  const receive = window.mainframeTranscriptReceive!;
  await receive({ version: 1, requestId: 'init', type: 'init', config });
  const send = { version: 1, requestId: 'send', type: 'send', chatId: 'first', text: 'Check the rain plan' };
  await receive(send);
  expect(JSON.parse(postMessage.mock.lastCall![0])).toMatchObject({ ok: false, code: 'send_failed' });
  await receive({ ...send, requestId: 'other' });
  expect(JSON.parse(postMessage.mock.lastCall![0])).toEqual({
    version: 1,
    type: 'result',
    requestId: 'other',
    ok: false,
  });
});
