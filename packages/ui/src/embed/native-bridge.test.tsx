import { getRecord } from '@/features/chat/outbox/outbox';
import { heldIds, heldTexts, hold, resetOutbox } from '@/features/chat/outbox/__tests__/outbox-kit';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@/lib/api/http';
import { useUiPrefs } from '@/store/ui-prefs';
import { installBridge, post } from './native-bridge';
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
    sendHeld: vi.fn(),
    subagentHistory: { around: vi.fn() },
  };
}

const receive = (input: object) => window.mainframeTranscriptReceive!(input);

/** Sends one command and returns what the native side is told about it. */
async function command(fields: object) {
  const sent = { version: 1, requestId: 'test', ...fields };
  await receive(sent);
  const { version, type, requestId, ...result } = publish.mock.lastCall![0];
  expect({ version, type, requestId }).toEqual({ version: 1, type: 'result', requestId: sent.requestId });
  return result;
}

it('signs its events with the secret of the first command, and starts without one', async () => {
  const controller = fixture('first', true);
  installBridge({ init: () => controller, openChat: () => controller });
  post({ type: 'ready' });
  await receive({ version: 1, requestId: 'a', type: 'init', config, secret: 'from-the-app' });
  await receive({ version: 1, requestId: 'b', type: 'stop' });
  post({ type: 'open-link', url: 'https://docs.example' });
  const signed = publish.mock.calls.map(([event]) => [event.type, event.secret]);
  expect(signed[0]).toEqual(['ready', undefined]);
  expect(signed.map(([type]) => type)).toEqual(expect.arrayContaining(['chat-state', 'result', 'open-link']));
  expect(signed.slice(1).every(([, secret]) => secret === 'from-the-app')).toBe(true);
});

async function openReadyChat() {
  const controller = fixture('first', true);
  installBridge({ init: () => controller, openChat: () => controller });
  expect(await command({ type: 'init', config })).toEqual({ ok: true });
  return controller;
}

it('tells Pocket when a queued message needs a fresh submission after a restart', async () => {
  const controller = await openReadyChat();
  const row = { messageId: 'm1', content: 'Review', delivery: 'context-lost' };
  controller.state.interactions.queued = { m1: row };
  controller.subscribeState.mock.calls[0]![0]();
  expect(publish.mock.lastCall![0].queueRows).toMatchObject([row]);
});

it('validates commands before and after init, reports the run state and follows the open chat', async () => {
  const first = fixture('first', false);
  const second = fixture('second', false);
  const init = vi.fn(() => first);
  installBridge({ init, openChat: () => second });

  expect(await command({ type: 'send', key: 'k1', text: 'fixture' })).toEqual({ ok: false });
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
  expect(await command({ requestId: 'not-ready', type: 'send', key: 'k1', text: 'fixture' })).toEqual({ ok: false });
  expect(first.sendMessage).not.toHaveBeenCalled();

  expect(await command({ type: 'open-chat', chatId: 'second' })).toEqual({ ok: true });
  expect(first.unsubscribe).toHaveBeenCalledOnce();
  expect(publish).toHaveBeenCalledWith(expect.objectContaining({ type: 'chat-state', chatId: 'second' }));
});

it('sends a repeated request once, with its images and steer', async () => {
  const { sendMessage } = await openReadyChat();
  const image = { name: 'fixture.png', mediaType: 'image/png', base64: 'AAAA' };
  const send = {
    version: 1,
    requestId: 'send',
    type: 'send',
    key: 'k1',
    chatId: 'first',
    text: '',
    steer: true,
    images: [image],
  };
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
        runConfig: { custom: { mainframeSteer: true, mainframeSendKey: 'k1' } },
      }),
      { inTranscript: true },
    ],
  ]);
  await command({ ...send, requestId: 'queue', text: 'Follow up', steer: false, images: [] });
  expect(sendMessage).toHaveBeenLastCalledWith(
    expect.objectContaining({ runConfig: { custom: { mainframeSendKey: 'k1' } } }),
    { inTranscript: true },
  );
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

it('says no when a send fails without leaving a message in the transcript', async () => {
  const { sendMessage } = await openReadyChat();
  sendMessage.mockRejectedValueOnce(new Error('Thread archived'));
  expect(await command({ type: 'send', key: 'k1', chatId: 'first', text: 'Go on' })).toEqual({ ok: false });
});

it('shows what a Stop or a lost reply gave back, keeps its edits and removal here, and sends it again on request', async () => {
  localStorage.clear();
  resetOutbox();
  const row = (id: string, second: number) => ({
    messageId: id,
    content: id,
    timestamp: `2026-01-01T00:00:0${second}.000Z`,
  });
  hold('first', row('back', 1));
  hold('first', row('in-after-all', 2));
  hold('first', row('on-its-way', 3), { state: 'sending' });
  const controller = await openReadyChat();
  controller.state.messages = [{ id: 'in-after-all' }];
  hold('first', row('maybe-in', 4), { unconfirmed: true });

  expect(publish.mock.lastCall![0]).toMatchObject({
    heldRows: [
      { messageId: 'back', content: 'back' },
      { messageId: 'maybe-in', unconfirmed: true },
    ],
  });
  expect(publish.mock.lastCall![0].heldRows[0]).not.toHaveProperty('unconfirmed');
  const key = getRecord('back')?.key;
  expect(await command({ type: 'edit-queued', chatId: 'first', messageId: 'back', text: 'again' })).toEqual({
    ok: true,
  });
  expect(heldTexts('first')[0]).toBe('again');
  expect(getRecord('back')?.key).not.toBe(key);
  const shown = [
    { messageId: 'back', content: 'again' },
    { messageId: 'maybe-in', content: 'maybe-in', unconfirmed: true },
  ];
  expect(await command({ type: 'send-held', chatId: 'first', rows: shown })).toEqual({ ok: true });
  expect(await command({ type: 'send-held', chatId: 'first', rows: [] })).toEqual({ ok: false });
  controller.sendHeld.mockResolvedValueOnce('changed');
  expect(await command({ type: 'send-held', chatId: 'first', rows: shown })).toEqual({
    ok: false,
    code: 'held_changed',
  });
  expect(await command({ type: 'remove-queued', chatId: 'first', messageId: 'back' })).toEqual({ ok: true });

  expect(controller.sendHeld.mock.calls).toEqual([
    ['back', shown],
    ['back', shown],
  ]);
  expect(controller.editQueued).not.toHaveBeenCalled();
  expect(controller.cancelQueued).not.toHaveBeenCalled();
  expect(heldIds('first')).toEqual(['in-after-all', 'on-its-way', 'maybe-in']);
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

it.each([
  ['an older host, which sends no choice, groups them', {}, false],
  ['a host that shows them', { showRunningSteps: true }, true],
])(
  "takes running steps from the host over the page's stored choice before the chat opens: %s",
  async (_what, choice, shown) => {
    localStorage.setItem('mf:ui-prefs', JSON.stringify({ state: { showRunningSteps: !shown }, version: 10 }));
    await useUiPrefs.persist.rehydrate();
    const controller = fixture('first', true);
    const init = vi.fn(() => ({ ...controller, opened: useUiPrefs.getState().showRunningSteps }));
    installBridge({ init, openChat: () => controller });
    expect(await command({ type: 'init', config: { ...config, ...choice } })).toEqual({ ok: true });
    expect(init.mock.results[0]!.value.opened).toBe(shown);
    await useUiPrefs.persist.rehydrate();
    expect(useUiPrefs.getState().showRunningSteps).toBe(shown);
  },
);

it("follows the host's running-steps choice as it changes, without opening the chat again", async () => {
  const controller = fixture('first', true);
  const init = vi.fn(() => controller);
  const openChat = vi.fn(() => controller);
  installBridge({ init, openChat });
  expect(await command({ type: 'init', config })).toEqual({ ok: true });
  for (const showRunningSteps of [true, false]) {
    expect(await command({ type: 'preferences', showRunningSteps, showMentionedFiles: !showRunningSteps })).toEqual({
      ok: true,
    });
    expect(useUiPrefs.getState()).toMatchObject({
      showRunningSteps,
      showMentionedFiles: !showRunningSteps,
      openLinksIn: 'browser',
    });
  }
  expect(await command({ type: 'preferences', showRunningSteps: 'yes', showMentionedFiles: true })).toEqual({
    ok: false,
  });
  expect(init).toHaveBeenCalledOnce();
  expect(openChat).not.toHaveBeenCalled();
});

it("opens the chat with the host's running-steps choice when the page cannot store it", async () => {
  const full = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw new DOMException('Storage is full', 'QuotaExceededError');
  });
  try {
    const controller = fixture('first', true);
    const init = vi.fn(() => ({ ...controller, opened: useUiPrefs.getState().showRunningSteps }));
    installBridge({ init, openChat: () => controller });
    expect(await command({ type: 'init', config: { ...config, showRunningSteps: true } })).toEqual({ ok: true });
    expect(init.mock.results[0]!.value.opened).toBe(true);
    expect(await command({ type: 'preferences', showRunningSteps: false, showMentionedFiles: false })).toEqual({
      ok: true,
    });
    expect(useUiPrefs.getState().showRunningSteps).toBe(false);
  } finally {
    full.mockRestore();
  }
});
