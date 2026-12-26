// @vitest-environment jsdom
/** What a Stop gives back to the composer's queue, and sending it again row by row. */
import { heldRecords, shownHeld } from '@/features/chat/outbox/held-rows';
import { change, purgeChat, recordsOf } from '@/features/chat/outbox/outbox';
import { heldIds, heldRows, hold as holdIn, resetOutbox } from '@/features/chat/outbox/__tests__/outbox-kit';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NotSentError, PromptConnectionLost } from '@qlan-ro/mainframe-client-core';
import { PROMPT_REFUSED, type PromptDraft } from '@qlan-ro/mainframe-types';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { sendHeldMessages } from '../chat-actions';
import { assertLive } from '../send-attempt';
import { CHAT, makeHost, ref, type HostRig } from './chat-action-kit';
import { deferred } from './acp-plane-kit';

const rows = () => heldRows(CHAT);
const held = () => rows().map((row) => row.messageId);
const hold = (id: string, second: number, overrides?: Parameters<typeof ref>[2]) =>
  holdIn(CHAT, ref(id, second, overrides));
const texts = ({ prompts }: HostRig) => prompts().map(([text]) => text);
let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  resetOutbox();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** One press for every row shown, as the phone sends them. */
const sendAll = (rig: HostRig) => sendHeldMessages(rig.host, 'm1', heldRecords(rig.host.getState()).map(shownHeld));

/** Runs `meanwhile` as each prompt is written, then writes it as the rig does. */
function whileWriting(rig: HostRig, meanwhile: () => void) {
  const write = rig.sendPrompt.getMockImplementation()!;
  rig.sendPrompt.mockImplementation((...args) => {
    meanwhile();
    return write(...args);
  });
}

it('sends the rows of a press once each, keeping each until the daemon has it', async () => {
  for (const [second, id] of ['m2', 'm3'].entries()) hold(id, second);
  hold('m4', 4, { attachmentIds: ['a1'] });
  const rig = makeHost();
  const heldDuring: string[][] = [];
  whileWriting(rig, () => heldDuring.push(held()));
  const all = heldIds(CHAT);

  await sendHeldMessages(rig.host, 'unknown');
  expect(rig.prompts()).toEqual([]);
  await Promise.all([sendAll(rig), sendAll(rig)]);

  expect(rig.prompts()).toEqual([
    ['text m2', {}],
    ['text m3', {}],
    ['text m4', { attachmentIds: ['a1'] }],
  ]);
  expect(heldDuring).toEqual([['m3', 'm4'], ['m4'], []]);
  expect(heldIds(CHAT)).toEqual(all);
  for (const index of [0, 1, 2]) await rig.settle(index, { kind: 'inserted', messageId: `in-${index}` });
  expect(heldIds(CHAT)).toEqual([]);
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

    await sendAll(rig);
    expect(rows()).toEqual([]);
    await rig.settle(0, { kind: 'refused', error });

    expect(rows()).toMatchObject([{ messageId: 'm1', content: 'text m1', state: 'failed', refused }]);
    const said = (error as { data?: { '_mainframe.dev'?: { reason: string } } }).data?.['_mainframe.dev'];
    const raw = said?.reason ?? (error as { message: string }).message;
    expect(warn).toHaveBeenCalledWith('[chat] a message was not confirmed', { chatId: CHAT, id: 'm1', raw });
  },
);

it('keeps a row whose prompt could not be written, with the reason', async () => {
  hold('m1', 1);
  const rig = makeHost();
  const lost = new NotSentError('connection closed');
  rig.sendPrompt.mockImplementationOnce(() => {
    throw lost;
  });

  await expect(sendAll(rig)).rejects.toBe(lost);

  expect(rows()).toEqual([
    expect.objectContaining({ messageId: 'm1', state: 'failed', refused: 'the connection to the daemon was lost.' }),
  ]);
});

const row = (id: string, second: number) => ({
  messageId: id,
  content: `text ${id}`,
  timestamp: ref(id, second).timestamp,
  key: expect.any(String),
  state: 'returned',
});

it.each<[string, object]>([
  ['lost its connection', { kind: 'uncertain', error: new Error('connection closed') }],
  [
    'was refused without the daemon ruling out delivery',
    { kind: 'refused', error: refusal('Chat chat-1 not running', {}) },
  ],
])(
  'gives back a row whose prompt %s as maybe delivered, where it stood, to go again under its key',
  async (_what, outcome) => {
    hold('m1', 1);
    hold('m2', 2);
    hold('m3', 3);
    const rig = makeHost();

    await sendHeldMessages(rig.host, 'm2');
    await sendHeldMessages(rig.host, 'm3');
    expect(texts(rig)).toEqual(['text m2', 'text m3']);
    await rig.settle(0, outcome as Parameters<HostRig['settle']>[1]);
    await rig.settle(1, { kind: 'inserted', messageId: 'message:0:top:m3' });

    expect(rows()).toMatchObject([row('m1', 1), { ...row('m2', 2), state: 'uncertain' }]);
    expect(rows()[0]).toEqual(row('m1', 1));
    await sendHeldMessages(rig.host, 'm2');
    expect(rig.keys()[2]).toBe(rig.keys()[0]);
  },
);

it.each([
  ['a Stop withdrew', 'session_cancel', ['m1', 'm2']],
  ['the session closed under', 'closed', ['m1', 'm2']],
  ['the user removed', 'removed', []],
])('gives back what %s, and only that', async (_what, reason, back) => {
  hold('m1', 1);
  hold('m2', 2);
  const rig = makeHost();
  await sendAll(rig);
  expect(rows()).toEqual([]);

  for (const index of [0, 1]) await rig.settle(index, { kind: 'withdrawn', reason, error: { code: -32800 } });

  expect(held()).toEqual(back);
  for (const kept of rows()) expect(kept.state).toBe('returned');
  if (back.length) await sendAll(rig);
  expect(texts(rig)).toEqual(back.length ? ['text m1', 'text m2', 'text m1', 'text m2'] : ['text m1', 'text m2']);
});

it('gives back a row a Stop withdrew as the daemon last queued it, where the row stood', async () => {
  hold('m1', 1);
  hold('m2', 2, { attachmentIds: ['a1'] });
  const rig = makeHost();
  await sendAll(rig);
  const draft = (id: string, content: string, attachmentIds?: string[]): PromptDraft => ({
    messageId: id,
    content,
    ...(attachmentIds && { attachmentIds }),
    timestamp: '2026-11-24T10:00:09.000Z',
  });

  await rig.settle(1, { kind: 'withdrawn', reason: 'session_cancel', draft: draft('q2', 'text m2'), error: {} });
  const edited = draft('q1', 'text m1, reworded', ['a2']);
  await rig.settle(0, { kind: 'withdrawn', reason: 'session_cancel', draft: edited, error: {} });

  expect(rows()).toEqual([{ ...row('m1', 1), content: 'text m1, reworded', attachmentIds: ['a2'] }, row('m2', 2)]);
});

it('sends nothing more once the chat is gone', async () => {
  hold('m1', 1);
  hold('m2', 2);
  const rig = makeHost();
  whileWriting(rig, () => purgeChat(CHAT));

  await sendAll(rig);

  expect(texts(rig)).toEqual(['text m1']);
});

/** Stops as `ChatStop` makes them: a send that began before one is not live any more. */
function stoppable(rig: HostRig) {
  let stops = 0;
  rig.host.beginSend = () => {
    const at = stops;
    return { live: () => at === stops, revision: 0 };
  };
  return () => void (stops += 1);
}

it.each([
  ['a second press', false, true, ['text m1', 'text m2']],
  ['a Stop', true, false, []],
])('sends each row once at most when the session loads after %s', async (_name, stops, pressAgain, sent) => {
  hold('m1', 1);
  hold('m2', 2);
  const before = rows();
  const rig = makeHost();
  const stop = stoppable(rig);
  const loaded = deferred<void>();
  rig.host.load = () => loaded.promise;
  const presses = [sendAll(rig)];
  if (stops) stop();
  if (pressAgain) presses.push(sendAll(rig));

  loaded.resolve();
  await Promise.all(presses);

  expect(texts(rig).sort()).toEqual(sent);
  expect(rows()).toEqual(sent.length ? [] : before);
});

it('keeps the rows, and says why, when the session does not load', async () => {
  hold('m1', 1, { attachmentIds: ['a1'] });
  hold('m2', 2);
  const before = rows();
  const rig = makeHost();
  rig.host.load = () => Promise.reject(new Error('daemon gone'));

  await expect(sendAll(rig)).rejects.toThrow('daemon gone');

  expect(rig.prompts()).toEqual([]);
  expect(rows()).toEqual([{ ...before[0], state: 'failed', refused: 'Daemon gone' }, before[1]]);
});

it('stops sending when the user switches daemons', async () => {
  const original = getActiveDaemon();
  hold('m1', 1);
  hold('m2', 2);
  const rig = makeHost();
  whileWriting(rig, () => setActiveDaemon({ ...original, id: 'switched' }));

  try {
    await sendAll(rig);
  } finally {
    setActiveDaemon(original);
  }

  expect(texts(rig)).toEqual(['text m1']);
  expect(held()).toEqual(['m2']);
});

/** A Stop as `ChatStop` makes one, overtaking a prompt that waits on the session's catch-up as the plane does. */
function stoppedWhileCatchingUp(rig: HostRig) {
  const caughtUp = deferred<void>();
  const stop = stoppable(rig);
  const write = rig.sendPrompt.getMockImplementation()!;
  rig.sendPrompt.mockImplementation(async (text, meta, key, live) => {
    await caughtUp.promise;
    assertLive(live);
    return write(text, meta, key, live);
  });
  return { stop, catchUp: () => caughtUp.resolve() };
}

it.each<[string, (rig: HostRig) => Promise<void>]>([
  ['a row never sent', async () => {}],
  [
    'a row whose earlier send may have reached the agent',
    async (rig) => {
      await sendAll(rig);
      await rig.settle(0, { kind: 'uncertain', error: new PromptConnectionLost() });
    },
  ],
])(
  'a Stop that overtakes %s on its way out gives it back as it was, unwritten, and a new press sends it',
  async (_what, before) => {
    hold('m1', 1, { attachmentIds: ['a1'] });
    const rig = makeHost();
    await before(rig);
    hold('m2', 2);
    const was = rows();
    const sentBefore = rig.prompts().length;
    const { stop: stopNow, catchUp } = stoppedWhileCatchingUp(rig);

    const press = sendAll(rig);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(rig.sendPrompt).toHaveBeenCalledTimes(sentBefore + 1);
    stopNow();
    catchUp();
    await press;

    expect(rows()).toEqual(was);
    await sendAll(rig);
    expect(rig.prompts().slice(sentBefore + 1)).toEqual([
      ['text m1', { attachmentIds: ['a1'] }],
      ['text m2', {}],
    ]);
    expect(rig.keys()[rig.keys().length - 2]).toBe(was[0]!.key);
    expect(held()).toEqual([]);
  },
);
