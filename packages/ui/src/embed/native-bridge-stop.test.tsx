// @vitest-environment jsdom
/** What the phone is told, and keeps, when a send is stopped or its page goes before it is out. */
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
import { useHeldQueue } from '@/features/chat/composer/queue/held-queue-store';
import { deferred } from '@/features/chat/controller/__tests__/acp-plane-kit';
import { CHAT_ID, flushMicrotasks, makeChat, makeController } from '@/features/chat/controller/__tests__/acp-test-kit';
import { installBridge } from './native-bridge';

const config = { version: 1, endpoint: 'http://localhost:3000', token: 'fixture', chatId: CHAT_ID };
const posted: { type: string; requestId?: string; ok?: boolean; code?: string; runState?: string }[] = [];
const results = () => posted.filter((event) => event.type === 'result').map(({ requestId, ok }) => ({ requestId, ok }));

beforeEach(() => {
  localStorage.clear();
  useHeldQueue.setState({ byChat: {} });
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
  const held = useHeldQueue.getState().byChat[CHAT_ID] ?? [];
  expect(held).toMatchObject([{ content: 'Look at this', attachmentIds: ['att-1'] }]);
  expect(Object.values(rig.ctrl.getState().pendingUserMessages)).toEqual([]);
});

it('refuses a held Send bound to rows a Stop changed, and sends the batch the phone shows next', async () => {
  const rig = makeController(CHAT_ID);
  await rig.ctrl.load();
  installBridge({ init: () => rig.ctrl, openChat: () => rig.ctrl });
  const receive = (command: object) => window.mainframeTranscriptReceive!({ version: 1, ...command });
  await receive({ type: 'init', requestId: 'init', config });
  useHeldQueue.getState().hold(CHAT_ID, { messageId: 'a', content: 'Held A', timestamp: '2026-01-01T00:00:00.000Z' });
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
  const held = () => useHeldQueue.getState().byChat[CHAT_ID] ?? [];
  expect(held().map(({ messageId, content }) => ({ messageId, content }))).toEqual([
    { messageId: 'a', content: 'Held A' },
    { messageId: expect.any(String), content: 'Image B' },
  ]);

  await receive({ type: 'send-held', requestId: 'stale', chatId: CHAT_ID, rows: shownA });
  expect(posted[posted.length - 1]).toMatchObject({ requestId: 'stale', ok: false, code: 'held_changed' });
  expect(rig.acpClient.promptCalls).toEqual([]);
  expect(held().map(({ claim }) => claim)).toEqual([undefined, undefined]);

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
  const held = useHeldQueue.getState();
  held.hold(CHAT_ID, { messageId: 'cut-off', content: 'Water the ferns', timestamp: '2026-01-01T00:00:00.000Z' });
  held.claimFrom(CHAT_ID, 'cut-off', 'press');
  held.startSending(CHAT_ID, 'cut-off', 'press', 'key');
  installBridge({ init: () => rig.ctrl, openChat: () => rig.ctrl });
  await window.mainframeTranscriptReceive!({ version: 1, type: 'init', requestId: 'init', config });
  expect(posted.filter((event) => event.type === 'chat-state').pop()).toMatchObject({
    heldRows: [{ messageId: 'cut-off', content: 'Water the ferns', unconfirmed: true }],
  });
  expect(useHeldQueue.getState().byChat[CHAT_ID]).toMatchObject([{ messageId: 'cut-off', idempotencyKey: 'key' }]);
});
