// @vitest-environment jsdom
/** What the phone is told, and keeps, when a send waits for its pictures, is stopped, or its page goes before it is out. */
import { recordsOf } from '@/features/chat/outbox/outbox';
import { heldRows, hold, resetOutbox, windowGone } from '@/features/chat/outbox/__tests__/outbox-kit';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('../lib/api/attachments', () => ({ uploadAttachments: vi.fn() }));
vi.mock('../lib/api/chats', () => ({
  getChat: vi.fn(),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
  unarchiveNativeSession: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn(), info: vi.fn() } }));

import { uploadAttachments } from '../lib/api/attachments';
import { getChat } from '../lib/api/chats';
import { deferred } from '@/features/chat/controller/__tests__/acp-plane-kit';
import { CHAT_ID, flushMicrotasks, makeChat, makeController } from '@/features/chat/controller/__tests__/acp-test-kit';
import { installBridge } from './native-bridge';

const config = { version: 1, endpoint: 'http://localhost:3000', token: 'fixture', chatId: CHAT_ID };
const posted: { type: string; requestId?: string; ok?: boolean; code?: string; runState?: string }[] = [];
const results = () => posted.filter((event) => event.type === 'result').map(({ requestId, ok }) => ({ requestId, ok }));

beforeEach(() => {
  localStorage.clear();
  resetOutbox();
  vi.mocked(getChat).mockResolvedValue(makeChat({ isRunning: false }));
  window.ReactNativeWebView = { postMessage: (json) => posted.push(JSON.parse(json)) };
});
afterEach(() => {
  posted.length = 0;
  delete window.ReactNativeWebView;
  delete window.mainframeTranscriptReceive;
});

it.each([
  ['an idle chat, whose Stop showed for the send alone', false],
  ['a running turn', true],
])('in %s, a Stop sent while the send uploads is answered first and the send comes back once', async (_n, running) => {
  const rig = makeController(CHAT_ID);
  await rig.ctrl.load();
  if (running) rig.acpClient.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state: 'running' });
  installBridge({ init: () => rig.ctrl, openChat: () => rig.ctrl });
  const receive = (command: object) => window.mainframeTranscriptReceive!({ version: 1, ...command });
  await receive({ type: 'init', requestId: 'init', config });
  const upload = deferred<string[]>();
  vi.mocked(uploadAttachments).mockReturnValueOnce(upload.promise);

  const image = { name: 'a.png', mediaType: 'image/png', base64: 'aGVsbG8=' };
  const send = receive({
    type: 'send',
    key: 'k1',
    requestId: 'send',
    chatId: CHAT_ID,
    text: 'Look at this',
    images: [image],
  });
  await flushMicrotasks();
  expect(posted.filter((event) => event.type === 'chat-state').pop()).toMatchObject({ runState: 'running' });
  await receive({ type: 'stop', requestId: 'stop', chatId: CHAT_ID });
  expect(results()).toEqual([
    { requestId: 'init', ok: true },
    { requestId: 'stop', ok: true },
  ]);

  upload.resolve(['att-1']);
  await send;
  await flushMicrotasks();
  expect(results()).toEqual([
    { requestId: 'init', ok: true },
    { requestId: 'stop', ok: true },
    { requestId: 'send', ok: true },
  ]);
  expect(rig.acpClient.promptCalls).toEqual([]);
  expect(rig.acpClient.cancelCalls).toEqual([CHAT_ID]);
  expect(heldRows(CHAT_ID)).toMatchObject([{ content: 'Look at this', attachmentIds: ['att-1'] }]);
  expect(recordsOf(CHAT_ID)).toHaveLength(1);
  expect(Object.values(rig.ctrl.getState().pendingUserMessages)).toEqual([]);
});

it('refuses a held Send bound to rows a Stop changed, and sends the batch the phone shows next', async () => {
  const rig = makeController(CHAT_ID);
  await rig.ctrl.load();
  installBridge({ init: () => rig.ctrl, openChat: () => rig.ctrl });
  const receive = (command: object) => window.mainframeTranscriptReceive!({ version: 1, ...command });
  await receive({ type: 'init', requestId: 'init', config });
  hold(CHAT_ID, { messageId: 'a', content: 'Held A', timestamp: '2026-01-01T00:00:00.000Z' });
  const shownA = [{ messageId: 'a', content: 'Held A' }];
  const upload = deferred<string[]>();
  vi.mocked(uploadAttachments).mockReturnValueOnce(upload.promise);
  const image = { name: 'b.png', mediaType: 'image/png', base64: 'aGVsbG8=' };
  const send = receive({
    type: 'send',
    key: 'k1',
    requestId: 'send',
    chatId: CHAT_ID,
    text: 'Image B',
    images: [image],
  });
  await flushMicrotasks();
  await receive({ type: 'stop', requestId: 'stop', chatId: CHAT_ID });
  upload.resolve(['att-b']);
  await send;
  await flushMicrotasks();
  const held = () => heldRows(CHAT_ID);
  expect(held().map(({ messageId, content }) => ({ messageId, content }))).toEqual([
    { messageId: 'a', content: 'Held A' },
    { messageId: expect.any(String), content: 'Image B' },
  ]);

  await receive({ type: 'send-held', requestId: 'stale', chatId: CHAT_ID, rows: shownA });
  expect(posted[posted.length - 1]).toMatchObject({ requestId: 'stale', ok: false, code: 'held_changed' });
  expect(rig.acpClient.promptCalls).toEqual([]);
  expect(held().map(({ state }) => state)).toEqual(['returned', 'returned']);

  const shownNow = posted.filter((event) => event.type === 'chat-state').pop() as unknown as { heldRows: object[] };
  expect(shownNow.heldRows).toHaveLength(2);
  await receive({ type: 'send-held', requestId: 'current', chatId: CHAT_ID, rows: shownNow.heldRows });
  await flushMicrotasks();
  expect(posted.filter((event) => event.requestId === 'current')).toMatchObject([{ ok: true }]);
  expect(rig.acpClient.promptCalls).toHaveLength(2);
});

it('shows a held message again when the page that was sending it is gone, under the key it went out with', async () => {
  const rig = makeController(CHAT_ID);
  await rig.ctrl.load();
  const row = { messageId: 'cut-off', content: 'Water the ferns', timestamp: '2026-01-01T00:00:00.000Z' };
  hold(CHAT_ID, row, { state: 'sending', written: true, key: 'key' });
  await windowGone('cut-off');
  installBridge({ init: () => rig.ctrl, openChat: () => rig.ctrl });
  await window.mainframeTranscriptReceive!({ version: 1, type: 'init', requestId: 'init', config });
  expect(posted.filter((event) => event.type === 'chat-state').pop()).toMatchObject({
    heldRows: [{ messageId: 'cut-off', content: 'Water the ferns', unconfirmed: true }],
  });
  expect(heldRows(CHAT_ID)).toMatchObject([{ messageId: 'cut-off', key: 'key' }]);
});

const image = { name: 'a.png', mediaType: 'image/png', base64: 'aGVsbG8=' };
async function openChat(running = false) {
  const rig = makeController(CHAT_ID, { capabilities: { queuedPrompts: true } });
  await rig.ctrl.load();
  if (running) rig.acpClient.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state: 'running' });
  installBridge({ init: () => rig.ctrl, openChat: () => rig.ctrl });
  const receive = (command: object) => window.mainframeTranscriptReceive!({ version: 1, chatId: CHAT_ID, ...command });
  await receive({ type: 'init', requestId: 'init', config });
  const send = (key: string, more: object) => receive({ type: 'send', key, requestId: key, text: key, ...more });
  const says = (more: object) => receive({ type: 'uploads', key: 'pictures', at: 2, total: 2, part: 0.5, ...more });
  return { ...rig, send, says, receive, prompts: () => rig.acpClient.promptCalls.map(({ text }) => text) };
}

it('frees the phone’s box while its pictures are under way, and gives the agent all messages in order', async () => {
  const { send, says, prompts, acpClient, ctrl } = await openChat();
  // Each looks for its turn every 250 ms: sent at these moments, the second looks before the first does.
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  await send('pictures', { images: [image, image], uploading: true });
  await pause(200);
  await send('first', {});
  await pause(150);
  await send('second', {});
  await send('third', { images: [image], attachmentIds: ['three'] });
  expect(results().slice(1)).toEqual([
    { requestId: 'pictures', ok: true },
    { requestId: 'first', ok: true },
    { requestId: 'second', ok: true },
    { requestId: 'third', ok: true },
  ]);
  // No queue row shows them yet, so the chat must.
  const { first, second, third } = ctrl.getState().pendingUserMessages;
  expect([first, second, third].map((message) => message?.queueing)).toEqual([undefined, undefined, undefined]);
  await says({});
  expect(prompts()).toEqual([]);

  await says({ attachmentIds: ['one', 'two'] });
  await vi.waitFor(() => expect(prompts()).toEqual(['pictures', 'first', 'second', 'third']), { timeout: 3000 });
  expect(JSON.stringify(acpClient.promptCalls[0])).toContain('"attachmentIds":["one","two"]');
  expect(uploadAttachments).not.toHaveBeenCalled();
});

it.each<[string, object, string | undefined]>([
  ['says which picture did not get through', { type: 'uploads', failed: true }, 'Picture 2 did not go through.'],
  ['lets a Stop take back a message that waits', { type: 'stop', requestId: 'stop' }, undefined],
])('%s, and keeps the message to send again', async (_name, command, reason) => {
  const { send, says, receive, prompts, ctrl } = await openChat();
  await send('pictures', { images: [image, image], uploading: true });
  await ('failed' in command ? says(command) : receive(command));
  const failed = () => Object.values(ctrl.getState().pendingUserMessages);
  await vi.waitFor(() => expect(failed()).toMatchObject([{ status: 'failed', text: 'pictures' }]), { timeout: 3000 });
  if (reason) expect(recordsOf(CHAT_ID)[0]?.reason).toBe(reason);
  expect(prompts()).toEqual([]);

  vi.mocked(uploadAttachments).mockResolvedValueOnce(['one', 'two']);
  await ctrl.retryMessage('pictures');
  expect(prompts()).toEqual(['pictures']);
});

it('shows a message that waits for its pictures behind a running turn', async () => {
  const { send, ctrl } = await openChat(true);
  await send('pictures', { images: [image], uploading: true });
  expect(Object.values(ctrl.getState().pendingUserMessages)[0]?.queueing).toBeUndefined();
});
