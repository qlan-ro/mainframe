// @vitest-environment jsdom
/** The queue a Stop takes back from the agent, and sending it again row by row. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NotSentError } from '@qlan-ro/mainframe-client-core';
import { PROMPT_REFUSED } from '@qlan-ro/mainframe-types';

vi.mock('../../../../lib/api/chats', () => ({ cancelQueuedMessage: vi.fn() }));

import { cancelQueuedMessage } from '../../../../lib/api/chats';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { CLAIM_MS, useHeldQueue } from '../../composer/queue/held-queue-store';
import { holdQueuedMessages, sendHeldMessages } from '../chat-actions';
import { CHAT, makeHost, PORT, ref, type HostRig } from './chat-action-kit';
import { deferred } from './acp-plane-kit';

const cancel = vi.mocked(cancelQueuedMessage);
const rows = () => useHeldQueue.getState().byChat[CHAT] ?? [];
const held = () => rows().map((row) => row.messageId);
const hold = (id: string, second: number, overrides?: Parameters<typeof ref>[2]) =>
  useHeldQueue.getState().hold(CHAT, ref(id, second, overrides));
const texts = ({ prompts }: HostRig) => prompts().map(([text]) => text);
let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  cancel.mockResolvedValue('cancelled');
  localStorage.clear();
  useHeldQueue.setState({ byChat: {} });
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('holds, oldest first, every queued message the agent had not picked up', async () => {
  cancel.mockImplementation(async (_port, _chat, id) => {
    if (id === 'unreachable') throw new Error('gone');
    return id === 'taken' ? 'sent' : 'cancelled';
  });
  const queued = [ref('m2', 5), ref('taken', 4), ref('unreachable', 3), ref('m1', 1)];
  const { host } = makeHost({ running: true, queued: [...queued, ref('delivered', 2, { delivery: 'unconfirmed' })] });

  await holdQueuedMessages(host);

  expect(cancel.mock.calls.map((call) => call.slice(0, 3))).toEqual(
    ['m2', 'taken', 'unreachable', 'm1'].map((id) => [PORT, CHAT, id]),
  );
  expect(held()).toEqual(['m1', 'm2']);
});

it.each([true, false])('writes a held message down unless the session is temporary (%s)', async (temporary) => {
  const { host } = makeHost({ running: true, queued: [ref('m1', 1)], chat: { temporary } });

  await holdQueuedMessages(host);

  expect(held()).toEqual(['m1']);
  expect((localStorage.getItem('mf:held-queue') ?? '').includes('text m1')).toBe(!temporary);
});

it('waits one second at most, so a slow daemon cannot hold a Stop up', async () => {
  vi.useFakeTimers();
  cancel.mockReturnValue(new Promise(() => {}));
  const { host } = makeHost({ running: true, queued: [ref('m1', 1)] });
  const settled = vi.fn();

  void holdQueuedMessages(host).then(settled);
  await vi.advanceTimersByTimeAsync(999);
  expect(settled).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);

  expect(settled).toHaveBeenCalledOnce();
});

it('with nothing queued, leaves what another window is sending alone', async () => {
  const claim = { by: 'another', press: 'theirs', at: Date.now() };
  const theirs = { messageId: 'm1', content: 'x', timestamp: 't', claim };
  localStorage.setItem('mf:held-queue', JSON.stringify({ state: { byChat: { [CHAT]: [theirs] } }, version: 1 }));
  window.dispatchEvent(new StorageEvent('storage', { key: 'mf:held-queue' }));

  await holdQueuedMessages(makeHost().host);

  expect(cancel).not.toHaveBeenCalled();
  expect(rows()).toEqual([theirs]);
});

/** Runs `meanwhile` as each prompt is written, then writes it as the rig does. */
function whileWriting(rig: HostRig, meanwhile: () => void) {
  const write = rig.sendPrompt.getMockImplementation()!;
  rig.sendPrompt.mockImplementation((...args) => {
    meanwhile();
    return write(...args);
  });
}

it('sends the chosen row and those behind it once each, dropping each once its prompt is written', async () => {
  for (const [second, id] of ['m1', 'm2', 'm3'].entries()) hold(id, second);
  hold('m4', 4, { attachmentIds: ['a1'] });
  const rig = makeHost();
  const heldDuring: string[][] = [];
  whileWriting(rig, () => heldDuring.push(held()));

  await sendHeldMessages(rig.host, 'unknown');
  expect(rig.prompts()).toEqual([]);
  await Promise.all([sendHeldMessages(rig.host, 'm2'), sendHeldMessages(rig.host, 'm2')]);

  expect(rig.prompts()).toEqual([
    ['text m2', {}],
    ['text m3', {}],
    ['text m4', { attachmentIds: ['a1'] }],
  ]);
  expect(heldDuring).toEqual([
    ['m1', 'm2', 'm3', 'm4'],
    ['m1', 'm3', 'm4'],
    ['m1', 'm4'],
  ]);
  expect(held()).toEqual(['m1']);
});

const refusal = (reason: string, extra: object = { neverDelivered: true }) => ({
  code: PROMPT_REFUSED,
  message: `prompt refused: ${reason}`,
  data: { '_mainframe.dev': { reason, ...extra } },
});
const HANDOFF = 'This message is too large to send with Codex’s context handoff. Shorten it.';
const ARCHIVED = 'Codex archived this thread. Unarchive it to continue.';

it.each<[string, { message?: string }, string, string?]>([
  ['a session that is not running', refusal('Chat chat-1 not running'), 'the session is not running.'],
  ['a process that is gone', refusal('Session s9 not spawned'), 'the session is not running.'],
  ['a full queue', refusal('Session s9 stdin queue is full'), 'the agent has too many messages waiting.'],
  [
    'a missing folder',
    refusal('Project directory does not exist or is not accessible: /tmp/x'),
    'the session’s folder is unavailable.',
  ],
  ['an unexplained failure', refusal('-32600: thread_4f2 not found'), 'the message could not be sent.'],
  ['a message too large for the handoff', refusal(HANDOFF), HANDOFF],
  [
    'an archived provider session',
    refusal(ARCHIVED, { neverDelivered: true, remedy: 'unarchive_native_session' }),
    ARCHIVED,
  ],
  [
    'a daemon that could not read it',
    { code: -32602, message: 'invalid params: prompt' } as object,
    'the daemon could not read it.',
  ],
  [
    'an unknown session',
    { code: -32002, message: 'session not found', data: { sessionId: CHAT } },
    'the daemon could not read it.',
  ],
])(
  'gives back a row refused by %s with the reason in plain words, and logs the raw one',
  async (_what, error, refused) => {
    hold('m1', 1);
    const rig = makeHost();

    await sendHeldMessages(rig.host, 'm1');
    expect(rows()).toEqual([]);
    await rig.settle(0, { kind: 'refused', error });

    expect(rows()).toEqual([expect.objectContaining({ messageId: 'm1', refused })]);
    expect(rows()[0]).not.toHaveProperty('unconfirmed');
    expect(rows()[0]).not.toHaveProperty('claim');
    const said = (error as { data?: { '_mainframe.dev'?: { reason: string } } }).data?.['_mainframe.dev'];
    const raw = said?.reason ?? (error as { message: string }).message;
    expect(warn).toHaveBeenCalledWith('[chat] held message refused', { chatId: CHAT, messageId: 'm1', raw });
  },
);

it('keeps a row whose prompt could not be written, with the reason', async () => {
  hold('m1', 1);
  const rig = makeHost();
  const lost = new NotSentError('connection closed');
  rig.sendPrompt.mockImplementationOnce(() => {
    throw lost;
  });

  await expect(sendHeldMessages(rig.host, 'm1')).rejects.toBe(lost);

  expect(rows()).toEqual([
    expect.objectContaining({ messageId: 'm1', refused: 'the connection to the daemon was lost.' }),
  ]);
  expect(rows()[0]).not.toHaveProperty('claim');
});

const row = (id: string, second: number) => ({
  messageId: id,
  content: `text ${id}`,
  timestamp: ref(id, second).timestamp,
  daemon: 'local',
});

it.each<[string, object]>([
  ['lost its connection', { kind: 'uncertain', error: new Error('connection closed') }],
  [
    'was refused without the daemon ruling out delivery',
    { kind: 'refused', error: refusal('Chat chat-1 not running', {}) },
  ],
])('gives back a row whose prompt %s as maybe delivered, where it stood', async (_what, outcome) => {
  hold('m1', 1);
  hold('m2', 2);
  hold('m3', 3);
  const rig = makeHost();

  await sendHeldMessages(rig.host, 'm2');
  expect(texts(rig)).toEqual(['text m2', 'text m3']);
  await rig.settle(0, outcome as Parameters<HostRig['settle']>[1]);
  await rig.settle(1, { kind: 'inserted', messageId: 'message:0:top:m3' });

  expect(rows()).toMatchObject([row('m1', 1), { ...row('m2', 2), unconfirmed: true }]);
  expect(rows()[0]).toEqual(row('m1', 1));
});

it.each([
  ['a Stop withdrew', 'session_cancel', ['m1', 'm2']],
  ['the session closed under', 'closed', ['m1', 'm2']],
  ['the user removed', 'removed', []],
])('gives back what %s, and only that', async (_what, reason, back) => {
  hold('m1', 1);
  hold('m2', 2);
  const rig = makeHost();
  await sendHeldMessages(rig.host, 'm1');
  expect(rows()).toEqual([]);

  for (const index of [0, 1]) await rig.settle(index, { kind: 'withdrawn', reason, error: { code: -32800 } });

  expect(held()).toEqual(back);
  for (const kept of rows()) expect(kept).not.toHaveProperty('unconfirmed');
  if (back.length) await sendHeldMessages(rig.host, 'm1');
  expect(texts(rig)).toEqual(back.length ? ['text m1', 'text m2', 'text m1', 'text m2'] : ['text m1', 'text m2']);
});

it('sends nothing more once the chat is gone', async () => {
  hold('m1', 1);
  hold('m2', 2);
  const rig = makeHost();
  whileWriting(rig, () => useHeldQueue.getState().clearChat(CHAT));

  await sendHeldMessages(rig.host, 'm1');

  expect(texts(rig)).toEqual(['text m1']);
});

it.each<[string, (rig: HostRig) => unknown, boolean, string[]]>([
  ['a Stop and a second press', ({ host }) => holdQueuedMessages(host), true, ['text m1', 'text m2']],
  [
    'a second press, the first one’s claim having run out',
    () => vi.setSystemTime(Date.now() + CLAIM_MS),
    true,
    ['text m1', 'text m2'],
  ],
  ['a Stop', ({ host }) => holdQueuedMessages(host), false, []],
])('sends each row once at most when the session loads after %s', async (_name, meanwhile, pressAgain, sent) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  hold('m1', 1);
  hold('m2', 2);
  const before = rows();
  const rig = makeHost();
  const loaded = deferred<void>();
  rig.host.load = () => loaded.promise;
  const presses = [sendHeldMessages(rig.host, 'm1')];
  await meanwhile(rig);
  if (pressAgain) presses.push(sendHeldMessages(rig.host, 'm1'));

  loaded.resolve();
  await Promise.all(presses);

  expect(texts(rig)).toEqual(sent);
  expect(rows()).toEqual(sent.length ? [] : before);
});

it('gives the rows back as they were when the session does not load', async () => {
  hold('m1', 1);
  const before = rows();
  const rig = makeHost();
  rig.host.load = () => Promise.reject(new Error('daemon gone'));

  await expect(sendHeldMessages(rig.host, 'm1')).rejects.toThrow('daemon gone');

  expect(rig.prompts()).toEqual([]);
  expect(rows()).toEqual(before);
});

it('stops sending when the user switches daemons', async () => {
  const original = getActiveDaemon();
  hold('m1', 1);
  hold('m2', 2);
  const rig = makeHost();
  whileWriting(rig, () => setActiveDaemon({ ...original, id: 'switched' }));

  try {
    await sendHeldMessages(rig.host, 'm1');
  } finally {
    setActiveDaemon(original);
  }

  expect(texts(rig)).toEqual(['text m1']);
  expect(held()).toEqual(['m2']);
});
