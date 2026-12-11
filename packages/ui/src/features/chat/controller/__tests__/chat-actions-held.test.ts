// @vitest-environment jsdom
/** The queue a Stop takes back from the agent, and sending it again row by row. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NotSentError } from '@qlan-ro/mainframe-client-core';

vi.mock('../../../../lib/api/chats', () => ({ cancelQueuedMessage: vi.fn() }));

import { cancelQueuedMessage } from '../../../../lib/api/chats';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { CLAIM_MS, useHeldQueue } from '../../composer/queue/held-queue-store';
import { forgetSent, heldTimestamp } from '../../composer/queue/sent-order';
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
  forgetSent(CHAT);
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

it('sends the chosen row and those behind it once each, dropping each when the daemon has it', async () => {
  for (const [second, id] of ['m1', 'm2', 'm3'].entries()) hold(id, second);
  hold('m4', 4, { attachmentIds: ['a1'] });
  const rig = makeHost();
  const heldDuring: string[][] = [];
  rig.sendPrompt.mockImplementation(async () => {
    heldDuring.push(held());
    return { queued: false };
  });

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
  code: -32002,
  message: `session unavailable: ${reason}`,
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
  ['a closed connection', new NotSentError('connection closed'), 'the connection to the daemon was lost.'],
])('keeps a row refused by %s with the reason in plain words, and logs the raw one', async (_what, error, refused) => {
  hold('m1', 1);
  const rig = makeHost();
  rig.sendPrompt.mockRejectedValueOnce(error);

  await expect(sendHeldMessages(rig.host, 'm1')).rejects.toBe(error);

  expect(rows()).toEqual([expect.objectContaining({ messageId: 'm1', refused })]);
  expect(rows()[0]).not.toHaveProperty('unconfirmed');
  expect(rows()[0]).not.toHaveProperty('claim');
  const raw = 'data' in error ? (error as ReturnType<typeof refusal>).data['_mainframe.dev'].reason : error.message;
  expect(warn).toHaveBeenCalledWith('[chat] held message refused', { chatId: CHAT, messageId: 'm1', raw });
});

const TIMEOUT = { code: -32000, message: 'request timed out' };
const REFUSED = refusal('Chat chat-1 not running');

it.each<[string, object[]]>([
  ['timed out', [TIMEOUT]],
  ['lost its connection', [{ code: -32000, message: 'connection closed' }]],
  ['failed without the daemon saying how', [refusal('Chat chat-1 not running', {})]],
  ['failed some other way', [new Error('offline')]],
  ['timed out after being refused', [REFUSED, TIMEOUT]],
  ['was refused after timing out', [TIMEOUT, REFUSED]],
])('marks a row whose prompt %s as maybe delivered, and stops there', async (_what, errors) => {
  hold('m2', 2);
  hold('m3', 3);
  const rig = makeHost();
  for (const error of errors) {
    rig.sendPrompt.mockRejectedValueOnce(error);
    await expect(sendHeldMessages(rig.host, 'm2')).rejects.toBe(error);
  }

  expect(texts(rig)).toEqual(errors.map(() => 'text m2'));
  const row = (id: string, second: number) => ({
    messageId: id,
    content: `text ${id}`,
    timestamp: ref(id, second).timestamp,
    daemon: 'local',
  });
  expect(rows()).toMatchObject([{ ...row('m2', 2), unconfirmed: true }, row('m3', 3)]);
  expect(rows()[1]).toEqual(row('m3', 3));
});

it('sends nothing more once the chat is gone', async () => {
  hold('m1', 1);
  hold('m2', 2);
  const rig = makeHost();
  rig.sendPrompt.mockImplementation(async () => {
    useHeldQueue.getState().clearChat(CHAT);
    return { queued: false };
  });

  await sendHeldMessages(rig.host, 'm1');

  expect(texts(rig)).toEqual(['text m1']);
});

it('sends nothing more after a Stop, whose rows can be sent again', async () => {
  for (const [second, id] of ['m1', 'm2', 'm3'].entries()) hold(id, second);
  const rig = makeHost();
  const first = deferred<{ queued: boolean }>();
  rig.sendPrompt.mockReturnValueOnce(first.promise);
  const sending = sendHeldMessages(rig.host, 'm1');
  await vi.waitFor(() => expect(rig.sendPrompt).toHaveBeenCalledOnce());

  await holdQueuedMessages(rig.host);
  first.resolve({ queued: false });
  await sending;
  expect(texts(rig)).toEqual(['text m1']);
  expect(held()).toEqual(['m2', 'm3']);
  for (const row of rows()) expect(row).not.toHaveProperty('unconfirmed');

  await sendHeldMessages(rig.host, 'm2');
  expect(texts(rig)).toEqual(['text m1', 'text m2', 'text m3']);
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

it('remembers where a row stood on the daemon it was sent to, and stops when the user switches', async () => {
  const original = getActiveDaemon();
  hold('m1', 1);
  hold('m2', 2);
  const rig = makeHost();
  rig.sendPrompt.mockImplementation(async () => {
    setActiveDaemon({ ...original, id: 'switched' });
    return { queued: true, queuedMessageId: 'q1' };
  });

  try {
    await sendHeldMessages(rig.host, 'm1');
    expect(heldTimestamp(CHAT, 'q1')).toBeUndefined();
  } finally {
    setActiveDaemon(original);
  }

  expect(texts(rig)).toEqual(['text m1']);
  expect(heldTimestamp(CHAT, 'q1')).toBe(ref('m1', 1).timestamp);
  expect(held()).toEqual(['m2']);
});
