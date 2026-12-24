import { describe, expect, it } from 'vitest';
import { voiceSendKey } from '../../src/voice/send-key';
import { settle, startLive } from './fakes';

describe('delegations', () => {
  it('sends the words up to the request as one message', async () => {
    const { target, media, clock } = await startLive();
    media.live.hear('fix the ', 1_000);
    media.live.hear('login test', 1_500);
    media.live.hear(' and also', 9_000);
    media.live.delegate('del_1', 2_000);
    expect(target.sent).toEqual([]);
    await clock.advance(1_000);
    expect(target.sent).toEqual([{ text: 'fix the login test', key: voiceSendKey('live_1', 'del_1') }]);
  });

  it('sends one message for a delegation reported twice', async () => {
    const { target, media, clock, ask } = await startLive();
    await ask('fix it', 'del_1', 1_000);
    media.live.hear('really', 1_050);
    media.live.delegate('del_1', 1_100);
    await clock.advance(5_000);
    expect(target.sent).toHaveLength(1);
  });

  it('waits for words still being transcribed', async () => {
    const { target, media, clock } = await startLive();
    media.live.delegate('del_1', 2_000);
    await clock.advance(1_000);
    media.live.hear('late words', 1_500);
    await clock.advance(1_000);
    expect(target.sent.map(({ text }) => text)).toEqual(['late words']);
  });

  it('puts words that miss their request into the next one, once', async () => {
    const { target, media, clock, ask } = await startLive();
    await ask('rename the file', 'del_1', 1_000);
    media.live.hear('to main', 1_050, 'evt-late');
    media.live.hear('to main', 1_050, 'evt-late');
    await ask(' and run it', 'del_2', 5_000);
    await ask('thanks', 'del_3', 9_000);
    await clock.advance(5_000);
    expect(target.sent.map(({ text }) => text)).toEqual(['rename the file', 'to main and run it', 'thanks']);
  });

  it('asks again when no words came, and sends nothing', async () => {
    const { target, media, clock } = await startLive();
    media.live.delegate('del_1', 2_000);
    await clock.advance(10_000);
    expect(target.sent).toEqual([]);
    expect(media.live.contents('commentary')).toEqual(['No words came through. Please say that again.']);
  });

  it('knows quietly that a second request for the same words is already sent', async () => {
    const { target, media, ask, clock } = await startLive();
    await ask('deploy it', 'del_1', 1_000);
    media.live.delegate('del_2', 1_300);
    await clock.advance(10_000);
    expect(target.sent).toHaveLength(1);
    expect(media.live.contents('commentary')).toEqual([]);
    expect(media.live.sent.filter(({ delegation_id }) => delegation_id === 'del_2').map(({ type }) => type)).toEqual([
      'session.thinking.append',
    ]);
  });

  it('sends a request made while the agent works like any other message', async () => {
    const { target, ask } = await startLive();
    await ask('first', 'del_1', 1_000);
    target.activity(true);
    await ask('second', 'del_2', 5_000);
    expect(target.sent.map(({ text }) => text)).toEqual(['first', 'second']);
    expect(target.stops).toBe(0);
  });
});

describe('unanswered sends', () => {
  it('retries under the same key and never on its own', async () => {
    const { target, engine, ask, clock } = await startLive();
    target.results.push({ kind: 'uncertain' }, { kind: 'uncertain' });
    await ask('deploy it', 'del_1', 1_000);
    await clock.advance(60_000);
    expect(target.sent).toHaveLength(1);
    expect(engine.getSnapshot().unconfirmed).toEqual(['deploy it']);

    await engine.end();
    expect(engine.getSnapshot().unconfirmed).toEqual(['deploy it']);
    await engine.retryUnconfirmed();
    await engine.retryUnconfirmed();
    await engine.retryUnconfirmed();
    expect(new Set(target.sent.map(({ key }) => key)).size).toBe(1);
    expect(target.sent).toHaveLength(3);
    expect(engine.getSnapshot().unconfirmed).toEqual([]);
  });

  it('keeps a refused message as a draft', async () => {
    const { target, engine, drafts, ask } = await startLive();
    target.results.push({ kind: 'returned' });
    await ask('deploy it', 'del_1', 1_000);
    await settle();
    expect(drafts).toEqual([{ targetId: 'chat-1', text: 'deploy it' }]);
    expect(engine.getSnapshot().notice).toBe('send-refused');
  });
});

describe('voiceSendKey', () => {
  const VALID = /^[A-Za-z0-9_-]{1,128}$/;

  it('uses only what a shared bot request id may hold', () => {
    expect(voiceSendKey('live_abc', 'del_1')).toMatch(VALID);
    expect(voiceSendKey('a:b/ü', '../😀')).toMatch(VALID);
    expect(voiceSendKey('s'.repeat(300), 'd')).toMatch(VALID);
  });

  it('is stable for the same ids and different for any other pair', () => {
    expect(voiceSendKey('a', 'b')).toBe(voiceSendKey('a', 'b'));
    const long = 'x'.repeat(200);
    const pairs = [
      ['a', 'b'],
      ['a-b', ''],
      ['a', '-b'],
      ['a:b', 'c'],
      ['a_b', 'c'],
      [`${long}1`, 'c'],
      [`${long}2`, 'c'],
      [long, 'c1'],
    ] as const;
    expect(new Set(pairs.map(([session, delegation]) => voiceSendKey(session, delegation))).size).toBe(pairs.length);
  });
});
