import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotSentError } from '@qlan-ro/mainframe-client-core';
import { AGENT_ERROR, createChatVoiceTarget } from '@qlan-ro/mainframe-client-core/voice/chat-target';
import type { TargetEvent } from '@qlan-ro/mainframe-client-core/voice/ports';
import { ReplyReader } from '@qlan-ro/mainframe-client-core/voice/speakable';
import type { Chat } from '@qlan-ro/mainframe-types';
import { agent, answerCallsWith, FakeSocket, FakeWorker, more, state, user } from './fake-worker';

vi.mock('expo-secure-store', () => ({ getItemAsync: async () => 'pairing' }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'id' }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => {} },
}));

const context = vi.hoisted(() => ({ read: vi.fn(async (): Promise<object | undefined> => undefined) }));
vi.mock('../../project-rules', () => ({ turnContext: context.read }));

const { ChatFollower } = await import('../chat-follower');

const server = { id: 'studio', label: 'Studio', host: 'studio.example', pairedAt: 0 };
const chat = { id: 'c1', adapterId: 'claude' } as Chat;
/** The chat as its worker has it now, and who hears of a change. */
let place: { chat: Chat; cwd: string };
/** Why the worker cannot say where the chat is. */
let lookup: Error | null = null;
let changed = () => {};
const followed = {
  server,
  chatId: 'c1',
  locate: async () => {
    if (lookup) throw lookup;
    return place;
  },
  watch: (listener: () => void) => ((changed = listener), () => (changed = () => {})),
};

let worker: FakeWorker;
beforeEach(() => {
  vi.useFakeTimers();
  place = { chat, cwd: '/work' };
  lookup = null;
  vi.stubGlobal('WebSocket', FakeSocket);
  worker = new FakeWorker('c1');
  answerCallsWith(worker);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const pass = (ms = 10) => vi.advanceTimersByTimeAsync(ms);

/** Voice in the chat: what it reads aloud, and what it knows of the turn. */
async function listen() {
  const said: string[] = [];
  const online: boolean[] = [];
  const reader = new ReplyReader();
  let now: Partial<Record<'running' | 'waiting', boolean>> = {};
  const target = createChatVoiceTarget(new ChatFollower({ ...followed, onOnline: (value) => online.push(value) }));
  const hangUp = target.follow((event: TargetEvent) => {
    if (event.type === 'reply') said.push(...reader.take(event.reply));
    if (event.type === 'activity') now = { ...now, running: event.running };
    if (event.type === 'attention') now = { ...now, waiting: event.waiting };
  });
  await pass();
  return { said, online, target, hangUp, now: () => now };
}

it('says what is spoken with the project’s shared rules and that it was spoken, and gives the words back without them', async () => {
  const { target } = await listen();
  context.read.mockRejectedValueOnce(new NotSentError('Couldn’t load the project instructions.'));
  expect(await target.send('Go on', 'k1')).toEqual({ kind: 'returned' });
  expect(worker.prompts).toEqual([]);
  const turnContext = { projectInstructions: 'Use titles' };
  context.read.mockResolvedValueOnce(turnContext);
  await target.send('Go on', 'k2');
  expect(context.read).toHaveBeenLastCalledWith(server, chat);
  expect(worker.prompts).toMatchObject([
    { _meta: { '_mainframe.dev': { turnContext: { ...turnContext, spoken: true } } } },
  ]);
});

describe('replies', () => {
  it('reads each paragraph once when a reply streams in and then arrives whole', async () => {
    const { said, target } = await listen();
    await target.send('How did the build go?', 'k1');
    worker.emit(more('a1', 'The build '));
    expect(said).toEqual([]);
    worker.emit(more('a1', 'passed.\n\nTwo notes'));
    expect(said).toEqual(['The build passed.']);
    worker.emit(agent('a1', 'The build passed.\n\nTwo notes need a title.'), state('idle'));
    worker.emit(agent('a1', 'The build passed.\n\nTwo notes need a title.'));
    expect(said).toEqual(['The build passed.', 'Two notes need a title.']);
  });

  it('stays silent about what was said before voice, and about other chats', async () => {
    worker.emit(user('u0', 'typed'), agent('a0', 'Old answer.'));
    const { said, target, now } = await listen();
    await target.send('hi', 'k1');
    worker.emit(state('idle'));
    worker.emitElsewhere('c2', agent('b1', 'Another chat.'));
    worker.emitElsewhere('c2', state('requires_action'));
    expect(said).toEqual([]);
    expect(now()).toEqual({ running: false, waiting: false });
  });

  it('never reads an error, a system line or a subagent as the agent', async () => {
    const { said, target } = await listen();
    await target.send('hi', 'k1');
    worker.emit(
      user('p1', 'Subagent prompt', { parentToolCallId: 't1' }),
      agent('p2', 'Subagent report.', { parentToolCallId: 't1' }),
      agent('s1', 'Conversation compacted', { kind: 'system' }),
      agent('x1', '401 token=abc', { kind: 'error', errorText: '401 token=abc' }),
      agent('a1', 'Done.'),
      state('idle'),
    );
    expect(said).toEqual([AGENT_ERROR, 'Done.']);
  });
});

describe('a lost line', () => {
  it.each<[string, () => void, number]>([
    ['closed', () => worker.hangUp(), 2_000],
    ['gone quiet', () => worker.goQuiet(), 150_000],
  ])('that was %s still brings what the agent said meanwhile, once', async (_, lose, wait) => {
    const { said, target } = await listen();
    await target.send('Go on', 'k1');
    worker.emit(agent('a1', 'First step done.'), agent('a2', 'Second'));
    lose();
    worker.emit(agent('a2', 'Second step done.'), agent('a3', 'All done.'), state('idle'));
    await pass(wait);
    expect(said).toEqual(['First step done.', 'Second step done.', 'All done.']);
    lose();
    await pass(wait);
    expect(said).toHaveLength(3);
  });

  it('says that the worker is offline until it answers again', async () => {
    const { online, target } = await listen();
    expect(online).toEqual([true]);
    worker.online = false;
    worker.hangUp();
    await pass(2_000);
    expect(online.at(-1)).toBe(false);
    const sent = target.send('Are you there?', 'k1');
    await pass();
    expect(await sent).toEqual({ kind: 'returned' });
    worker.online = true;
    await pass(5_000);
    expect(online.at(-1)).toBe(true);
    expect(worker.lines).toHaveLength(1);
  });

  it('does not call a worker that keeps hanging up in a tight loop', async () => {
    await listen();
    for (let second = 0; second < 5; second++) {
      worker.hangUp();
      await pass(1_000);
    }
    expect(worker.dialled.length).toBeLessThanOrEqual(6);
  });

  it.each(['a resync', 'a new epoch behind a lost line'])('takes the chat again after %s', async (what) => {
    const { said, target } = await listen();
    await target.send('Go on', 'k1');
    worker.emit(agent('a1', 'One.'), agent('a2', 'Two'));
    if (what !== 'a resync') worker.hangUp();
    worker.resync();
    worker.emit(agent('a2', 'Two, complete.'), state('idle'));
    await pass(2_000);
    worker.emit(agent('a3', 'Three.'));
    expect(said).toEqual(['One.', 'Two, complete.', 'Three.']);
  });

  it('takes the chat again when a resync comes while it is reconnecting', async () => {
    const { said, target } = await listen();
    await target.send('Go on', 'k1');
    worker.emit(agent('a1', 'One.'));
    worker.beforeReply = () => worker.resync();
    worker.hangUp();
    await pass(2_000);
    worker.emit(agent('a2', 'Two.'), state('idle'));
    expect(said).toEqual(['One.', 'Two.']);
  });
});

it('reports an approval while it is open and leaves the answer to the screen', async () => {
  const { target, now } = await listen();
  await target.send('Delete the branch', 'k1');
  worker.emit(state('requires_action'));
  worker.ask(7, 'Bash');
  expect(now()).toEqual({ running: true, waiting: true });
  worker.hangUp();
  await pass(2_000);
  expect(now()).toEqual({ running: true, waiting: true });
  worker.emit(state('running'));
  expect(now()).toEqual({ running: true, waiting: false });
  expect(worker.answers).toEqual([]);
});

describe('a chat that moved while voice is on', () => {
  const codex = () => ({ ...place, chat: { ...chat, adapterId: 'codex' } as Chat });
  const worktree = () => ({ ...place, cwd: '/work/.worktrees/fix' });

  it.each([
    ['another provider', codex],
    ['a worktree', worktree],
  ])('to %s takes the next words there, without a reconnect of its own', async (_, moved) => {
    const { target } = await listen();
    place = moved();
    const sent = target.send('Go on', 'k1');
    await pass();
    expect(await sent).toEqual({ kind: 'sent' });
    expect(worker.dialled.at(-1)).toContain(place.chat.adapterId);
    expect(worker.cwds.at(-1)).toBe(place.cwd);
    expect(worker.lines).toHaveLength(1);
    expect(context.read).toHaveBeenLastCalledWith(server, place.chat);
  });

  it('is followed as soon as the phone hears of it, and only then', async () => {
    const { said, target } = await listen();
    await target.send('Go on', 'k1');
    changed();
    await pass();
    expect(worker.dialled).toHaveLength(1);
    place = codex();
    changed();
    await pass(2_000);
    worker.emit(agent('a1', 'Done.'), state('idle'));
    expect(worker.dialled).toHaveLength(2);
    expect(said).toEqual(['Done.']);
  });

  it('is followed when the phone hears of it while the first line is being opened', async () => {
    worker.beforeReply = () => {
      place = codex();
      changed();
    };
    await listen();
    await pass(2_000);
    expect(worker.dialled).toHaveLength(2);
    expect(worker.dialled[1]).toContain('codex');
  });

  it('is followed when the first words wait for that line', async () => {
    worker.beforeReply = () => void (place = codex());
    const target = createChatVoiceTarget(new ChatFollower({ ...followed, onOnline() {} }));
    const sent = target.send('Go on', 'k1');
    await pass(50);
    expect(await sent).toEqual({ kind: 'sent' });
    expect(worker.dialled.at(-1)).toContain('codex');
  });

  it('is found again after a lost line', async () => {
    const { online } = await listen();
    worker.online = false;
    worker.hangUp();
    await pass(2_000);
    place = worktree();
    worker.online = true;
    await pass(5_000);
    expect(online.at(-1)).toBe(true);
    expect(worker.cwds.at(-1)).toBe(place.cwd);
  });

  it('gets no words while nobody can tell where it is, and the next ones once somebody can', async () => {
    const { target } = await listen();
    lookup = new Error('network');
    const first = target.send('Go on', 'k1');
    await pass();
    expect(await first).toEqual({ kind: 'returned' });
    expect(worker.prompts).toEqual([]);
    lookup = null;
    const second = target.send('Go on', 'k2');
    await pass();
    expect(await second).toEqual({ kind: 'sent' });
  });

  it('gets no more words once it is gone', async () => {
    const { target } = await listen();
    lookup = new NotSentError('The session is gone.');
    const sent = target.send('Go on', 'k1');
    await pass();
    expect(await sent).toEqual({ kind: 'returned' });
    expect(worker.prompts).toEqual([]);
  });
});

describe('leaving', () => {
  it('hangs up and does not call again', async () => {
    const { hangUp, online } = await listen();
    hangUp();
    await pass(10_000);
    expect(worker.lines).toEqual([]);
    expect(worker.dialled).toHaveLength(1);
    expect(online).toEqual([true]);
  });

  it('opens no line when voice ends before the first one was made', async () => {
    const follower = new ChatFollower({ ...followed, onOnline() {} });
    follower.subscribe(() => {})();
    await pass(10_000);
    expect(worker.lines).toEqual([]);
  });

  it('keeps the new line when voice comes back while the old one is failing', async () => {
    const follower = new ChatFollower({ ...followed, onOnline() {} });
    worker.online = false;
    const leave = follower.subscribe(() => {});
    await pass(0);
    leave();
    worker.online = true;
    follower.subscribe(() => {});
    await pass(500);
    expect(worker.lines).toHaveLength(1);
  });

  it('still sends a message again after voice ended, under its own key, then hangs up', async () => {
    const { target, hangUp } = await listen();
    hangUp();
    const sent = target.send('Once more', 'k1');
    await pass();
    expect(await sent).toEqual({ kind: 'sent' });
    expect(worker.prompts).toMatchObject([{ idempotencyKey: 'k1' }]);
    expect(worker.lines).toEqual([]);
  });

  it.each<[string, () => void, string]>([
    ['is taken', () => worker.release(), 'sent'],
    ['loses its worker', () => worker.hangUp(), 'uncertain'],
  ])('stays on the line for a queued message until it %s, then hangs up', async (_, settleIt, kind) => {
    const { target, hangUp } = await listen();
    worker.busy = true;
    const sent = target.send('And then deploy', 'k1');
    await pass();
    hangUp();
    await pass(10_000);
    expect(worker.lines).toHaveLength(1);
    settleIt();
    expect(await sent).toEqual({ kind });
    await pass(10_000);
    expect(worker.lines).toEqual([]);
    expect(worker.dialled).toHaveLength(1);
  });

  it('stops the agent only when asked', async () => {
    const first = await listen();
    first.hangUp();
    const { target } = await listen();
    expect(worker.cancelled).toBe(0);
    await target.stop();
    expect(worker.cancelled).toBe(1);
  });
});
