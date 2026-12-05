import { afterEach, expect, it, vi } from 'vitest';
import { installBridge } from './native-bridge';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';

const config = { version: 1, endpoint: 'http://localhost:3000', token: 'fixture', chatId: 'first' };

afterEach(() => {
  delete window.ReactNativeWebView;
  delete window.mainframeTranscriptReceive;
});

function fixture(chatId: string) {
  const state = {
    chatId,
    loadState: { type: 'loading' },
    runState: { type: 'running' },
    interactions: { queued: {}, permissions: { fixture: {} } },
    chatConfig: { status: 'archived' },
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
