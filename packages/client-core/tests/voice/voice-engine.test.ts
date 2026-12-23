import { describe, expect, it } from 'vitest';
import { VoiceNotAllowed } from '../../src/voice/ports';
import { createHarness, FakeTarget, settle, startLive } from './fakes';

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
    await engine.sendDraft('what broke today?');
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
    await engine.sendDraft('hello');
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
    await engine.sendDraft('what broke?');
    expect(engine.getSnapshot()).toMatchObject({ phase: 'off', ended: 'not-allowed' });
    expect(drafts.map(({ text }) => text)).toEqual(['what broke?']);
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
