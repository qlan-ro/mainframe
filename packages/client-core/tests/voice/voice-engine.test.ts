import { describe, expect, it } from 'vitest';
import { VoiceNotAllowed } from '../../src/voice/ports';
import { createHarness, FakeTarget, settle, startExact, startLive } from './fakes';

describe('one session at a time', () => {
  it('ends the first session before the next one opens', async () => {
    const { engine, media, target, log, drafts, api } = await startLive();
    media.live.hear('half a thought', 1_000);
    const other = new FakeTarget('chat-2');
    await engine.start('live', other);
    expect(log).toEqual(['live opened', 'live closed', 'live opened']);
    expect(api.ended).toEqual(['live_1']);
    expect(target.followers).toBe(0);
    expect(drafts).toEqual([{ targetId: 'chat-1', text: 'half a thought' }]);
    expect(engine.getSnapshot().targetId).toBe('chat-2');
  });

  it('keeps only the last of two starts made at once', async () => {
    const { engine, media, target } = createHarness();
    const other = new FakeTarget('chat-2');
    await Promise.all([engine.start('live', target), engine.start('live', other)]);
    expect(media.connections.filter(({ closed }) => !closed)).toHaveLength(1);
    expect([target.followers, other.followers]).toEqual([0, 1]);
  });

  it('speaks to the chat it was started in', async () => {
    const { engine, target, ask } = await startLive();
    await ask('one', 'del_1', 1_000);
    await ask('two', 'del_2', 5_000);
    expect(target.sent).toHaveLength(2);
    expect(engine.getSnapshot().targetId).toBe('chat-1');
  });

  it('ends voice without stopping the agent or drafting small talk', async () => {
    const { engine, target, media, drafts } = await startLive();
    media.live.hear('thanks, bye', 1_000);
    await engine.end();
    expect(target.stops).toBe(0);
    expect(drafts).toEqual([]);
    expect(engine.getSnapshot()).toMatchObject({ phase: 'off', ended: null });
  });
});

describe('resuming', () => {
  it('opens one connection for two taps', async () => {
    const { engine, media } = await startLive();
    media.live.events.lost();
    await Promise.all([engine.resume(), engine.resume()]);
    expect(media.connections.filter(({ closed }) => !closed)).toHaveLength(1);
    expect(media.connections).toHaveLength(2);
  });
});

describe('typed text', () => {
  it.each<[string, (harness: ReturnType<typeof createHarness>) => Promise<unknown>]>([
    ['voice is off', async () => {}],
    [
      'there is no key',
      ({ api, engine, target }) => {
        api.hasKey = false;
        return engine.start('live', target);
      },
    ],
    [
      'voice is still connecting',
      async ({ api, engine, target }) => {
        api.status = () => new Promise(() => {});
        void engine.start('live', target);
        await settle();
      },
    ],
    [
      'the worker could not be asked',
      ({ api, engine, target }) => {
        api.status = () => Promise.reject(new Error('unreachable'));
        return engine.start('live', target);
      },
    ],
    [
      'the agent waits for the screen',
      async ({ engine, target }) => {
        await engine.start('live', target);
        target.waiting(true);
      },
    ],
  ])('stays with the caller while %s', async (_, arrange) => {
    const harness = createHarness();
    await arrange(harness);
    expect(harness.engine.sendDraft('Run the tests')).toBe(false);
    await settle();
    expect(harness.target.sent).toEqual([]);
    expect(harness.drafts).toEqual([]);
  });

  it('is read in Live even after the person cut the last answer off', async () => {
    const { engine, target, media } = await startLive();
    engine.interrupt();
    expect(engine.sendDraft('Run the tests')).toBe(true);
    target.reply('They pass.');
    expect(media.live.contents('commentary')).toEqual(['They pass.']);
  });

  it('is only listened for when the chat sends it itself, also while the agent waits for the screen', async () => {
    const { engine, target, media } = await startLive();
    engine.interrupt();
    target.waiting(true);
    engine.expectReply('What is in this photo?');
    expect(target.sent).toEqual([]);
    expect(target.expected.map(({ text }) => text)).toEqual(['What is in this photo?']);
    target.reply('A fern.', { sentKey: target.expected[0]!.key });
    expect(media.live.contents('commentary')).toContain('A fern.');
  });

  it('comes back when the chat refuses it', async () => {
    const { engine, target, drafts } = await startLive();
    target.results.push({ kind: 'returned' });
    expect(engine.sendDraft('Run the tests')).toBe(true);
    await settle();
    expect(drafts).toEqual([{ targetId: 'chat-1', text: 'Run the tests' }]);
  });
});

it('lets the person dismiss words without an answer, and does not send them again', async () => {
  const { engine, target } = await startLive();
  target.results.push({ kind: 'uncertain' });
  engine.sendDraft('Run the tests');
  await settle();
  expect(engine.getSnapshot().unconfirmed).toEqual(['Run the tests']);
  engine.dismissUnconfirmed();
  expect(engine.getSnapshot().unconfirmed).toEqual([]);
  await engine.retryUnconfirmed();
  expect(target.sent).toHaveLength(1);
});

describe('shared bots', () => {
  function shared() {
    const harness = createHarness();
    harness.target.audience = async () => ({ revision: 3, readers: 'Everyone with access to the build worker' });
    return harness;
  }

  it('holds exact text for the person to send, and then reads the reply', async () => {
    const { engine, target, drafts, api, log } = shared();
    await engine.start('exact', target);
    api.transcripts.push('what broke?');
    await engine.record();
    await engine.finishRecording();
    expect(target.sent).toEqual([]);
    expect(drafts.map(({ text }) => text)).toEqual(['what broke?']);
    engine.sendDraft('what broke today?');
    expect(target.sent.map(({ text }) => text)).toEqual(['what broke today?']);
    target.reply('Nothing.');
    await settle();
    expect(log).toContain('read: Nothing.');
  });

  it('reports who reads before the first send', async () => {
    const { engine, target } = shared();
    const audiences: (number | undefined)[] = [];
    target.send = async () => {
      audiences.push(engine.getSnapshot().audience?.revision);
      return { kind: 'sent' };
    };
    await engine.start('exact', target);
    engine.sendDraft('hello');
    expect(audiences).toEqual([3]);
  });

  it('stops when the audience changed and keeps the words', async () => {
    const { engine, target, media, clock, drafts } = shared();
    target.results.push({ kind: 'audience-changed' });
    await engine.start('live', target);
    media.live.hear('tell nobody', 1_000);
    media.live.delegate('del_1', 1_100);
    await clock.advance(1_000);
    expect(engine.getSnapshot()).toMatchObject({ phase: 'off', ended: 'audience-changed' });
    expect(media.live.closed).toBe(true);
    expect(drafts.map(({ text }) => text)).toEqual(['tell nobody']);
  });

  it('opens no microphone in a project that does not allow voice, and says why it ended', async () => {
    const { engine, target, log } = shared();
    target.audience = () => Promise.reject(new VoiceNotAllowed());
    await engine.start('live', target);
    expect(engine.getSnapshot()).toMatchObject({ phase: 'off', ended: 'not-allowed' });
    expect(log).toEqual([]);
  });

  it('stops when the owner turns voice off, and keeps the words', async () => {
    const { engine, target, drafts } = shared();
    target.results.push({ kind: 'not-allowed' });
    await engine.start('exact', target);
    engine.sendDraft('what broke?');
    await settle();
    expect(engine.getSnapshot()).toMatchObject({ phase: 'off', ended: 'not-allowed' });
    expect(drafts.map(({ text }) => text)).toEqual(['what broke?']);
  });
});

describe('the last answer', () => {
  it('that came during a call is said once asked for, with the microphone still off', async () => {
    const { engine, target, media, ask } = await startLive();
    await ask('status', 'del_1', 1_000);
    engine.setMuted(true);
    engine.pause('call');
    target.reply('All green.', { done: false });
    target.reply('All green.\n\nNow the docs.');
    expect(media.live.contents('commentary')).toEqual([]);
    expect(engine.getSnapshot().answer).toBe('unheard');

    engine.repeatAnswer();
    expect(media.live.contents('commentary')).toEqual(['All green.', 'Now the docs.']);
    expect(engine.getSnapshot()).toMatchObject({ answer: 'said', microphoneOn: false });

    engine.setMuted(false);
    media.live.hear('thanks', 9_000);
    expect(engine.getSnapshot().answer).toBeNull();
  });

  it('is read again in Exact from its start, until the person talks', async () => {
    const { engine, target, log, say } = await startExact();
    await say('status');
    target.activity(true);
    target.reply('One.\n\nTwo.');
    expect(engine.getSnapshot().answer).toBeNull();
    target.activity(false);
    await settle();
    log.length = 0;
    engine.repeatAnswer();
    await settle();
    expect(log.filter((line) => line.startsWith('read: '))).toEqual(['read: One.', 'read: Two.']);

    await engine.record();
    await engine.cancelRecording();
    expect(engine.getSnapshot().answer).toBeNull();
  });
});

describe('snapshots', () => {
  it('returns the same object until something changes', async () => {
    const { engine, target } = await startLive();
    const before = engine.getSnapshot();
    expect(engine.getSnapshot()).toBe(before);
    let calls = 0;
    const unsubscribe = engine.subscribe(() => calls++);
    target.activity(true);
    expect(engine.getSnapshot()).toMatchObject({ phase: 'working', agentRunning: true });
    unsubscribe();
    const seen = calls;
    target.activity(false);
    expect(seen).toBeGreaterThan(0);
    expect(calls).toBe(seen);
  });
});
