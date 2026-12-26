import { describe, expect, it } from 'vitest';
import { NEEDS_YOU, NOT_SENT } from '../../src/voice/driver';
import { ApiRequestError } from '../../src/api/http';
import { MicrophoneDenied } from '../../src/voice/ports';
import { settle, startExact } from './fakes';

const reads = (log: string[]) => log.filter((line) => line.startsWith('read: ')).map((line) => line.slice(6));

describe('exact mode', () => {
  it('sends what was said and reads the reply word for word, without its code', async () => {
    const { engine, target, log, say } = await startExact();
    expect(engine.getSnapshot().phase).toBe('ready');
    await say(' run the tests ');
    expect(target.sent.map(({ text }) => text)).toEqual(['run the tests']);
    target.reply('Use **this**:\n\n```ts\nsecret()\n```\n\nSee [the guide](https://example.com/x).');
    await settle();
    expect(reads(log)).toEqual(['Use this:', 'Code block.', 'See the guide.']);
  });

  it('asks to say it again after a recording too short to hold a word', async () => {
    const { engine, target, media, api } = await startExact();
    media.recording = { ...media.recording, durationMs: 120 };
    api.transcripts.push(new ApiRequestError('no', [], 400, 'voice_provider_refused'));
    await engine.record();
    await engine.finishRecording();
    expect(engine.getSnapshot()).toMatchObject({ phase: 'ready', notice: 'nothing-heard' });
    expect(target.sent).toEqual([]);
  });

  it('releases the microphone before it reads', async () => {
    const { engine, target, log, say } = await startExact();
    await say('first');
    log.length = 0;
    await engine.record();
    expect(engine.getSnapshot()).toMatchObject({ phase: 'listening', microphoneOn: true });
    target.reply('Arrived while recording.');
    await settle();
    expect(reads(log)).toEqual([]);
    await engine.finishRecording();
    await settle();
    expect(log.filter((line) => line !== 'speech stopped')).toEqual([
      'microphone on',
      'microphone released',
      'read: Arrived while recording.',
    ]);
  });

  it('interrupts the reading, not the work, until the next request', async () => {
    const { engine, target, speech, log, say } = await startExact();
    await say('first');
    speech.hold = true;
    target.reply('One.\n\nTwo.\n\nThr', { done: false });
    expect(engine.getSnapshot().phase).toBe('speaking');
    engine.interrupt();
    target.reply('One.\n\nTwo.\n\nThree.');
    await settle();
    expect(reads(log)).toEqual(['One.']);
    expect(target.stops).toBe(0);
    speech.hold = false;
    await say('second');
    target.reply('Four.', { id: 'part-2' });
    await settle();
    expect(reads(log)).toEqual(['One.', 'Four.']);
  });

  it('reads on after a pause of the device, unless the person had cut the answer off', async () => {
    const { engine, target, log, say } = await startExact();
    await say('first');
    engine.pause('call');
    target.reply('One.\n\nTw', { done: false });
    engine.unpause('call');
    target.reply('One.\n\nTwo.');
    await settle();
    expect(reads(log)).toEqual(['Two.']);

    engine.interrupt();
    engine.pause('call');
    engine.unpause();
    target.reply('Three.', { id: 'part-2' });
    await settle();
    expect(reads(log)).toEqual(['Two.']);
  });

  it('drops the rest of an answer the person talks over', async () => {
    const { target, speech, log, say } = await startExact();
    await say('first');
    speech.hold = true;
    target.reply('One.\n\nTwo.\n\nThree.');
    speech.hold = false;
    await say('second');
    target.reply('Four.', { id: 'part-2' });
    await settle();
    expect(reads(log)).toEqual(['One.', 'Four.']);
  });

  it('says when a request was refused', async () => {
    const { target, drafts, log, say } = await startExact();
    target.results.push({ kind: 'returned' });
    await say('deploy it');
    expect(drafts.map(({ text }) => text)).toEqual(['deploy it']);
    expect(reads(log)).toEqual([NOT_SENT]);
  });

  it('retries a recording once the missing key was added', async () => {
    const { engine, target, api, say } = await startExact();
    api.transcripts.push(new ApiRequestError('no', [], 409, 'voice_no_key'));
    await say('ignored');
    expect(engine.getSnapshot().phase).toBe('no-key');
    await engine.retryRecording();
    expect(engine.getSnapshot()).toMatchObject({ phase: 'ready', notice: null });
    expect(target.sent).toHaveLength(1);
  });

  it('drafts words recorded just before an approval, even when it is given meanwhile', async () => {
    const { engine, target, drafts, log, api } = await startExact();
    api.transcripts.push('yes, allow it');
    await engine.record();
    target.waiting(true);
    expect(engine.getSnapshot()).toMatchObject({ phase: 'needs-you', microphoneOn: false });
    target.waiting(false);
    await settle();
    await settle();
    expect(target.sent).toEqual([]);
    expect(drafts.map(({ text }) => text)).toEqual(['yes, allow it']);
    expect(reads(log)).toEqual([NEEDS_YOU]);
  });

  it('does not record while the agent waits for the screen', async () => {
    const { engine, target, media } = await startExact();
    target.waiting(true);
    await engine.record();
    expect(media.recordings).toEqual([]);
  });

  it('keeps a recording that could not be transcribed', async () => {
    const { engine, target, api, say } = await startExact();
    api.transcripts.push(new Error('offline'));
    await say('ignored');
    expect(target.sent).toEqual([]);
    expect(engine.getSnapshot()).toMatchObject({ canRetryRecording: true, notice: 'unreachable' });
    await engine.retryRecording();
    expect(target.sent.map(({ text }) => text)).toEqual(['ignored']);
    expect(engine.getSnapshot()).toMatchObject({ canRetryRecording: false, notice: null });
  });

  it('sends nothing for a silent, cancelled or refused recording', async () => {
    const { engine, target, media, say } = await startExact();
    await say('  ');
    expect(engine.getSnapshot().notice).toBe('nothing-heard');
    await engine.record();
    await engine.cancelRecording();
    expect(media.recordings[1]).toEqual({ cancelled: true });
    media.recordError = new MicrophoneDenied();
    await engine.record();
    expect(engine.getSnapshot().phase).toBe('no-permission');
    media.recordError = null;
    await engine.record();
    expect(engine.getSnapshot().phase).toBe('listening');
    expect(target.sent).toEqual([]);
  });

  it('counts the time while it records, and the cost of what it transcribed', async () => {
    const { engine, clock } = await startExact();
    await engine.record();
    await clock.advance(7_000);
    expect(engine.usage()).toEqual({ elapsedMs: 7_000, estimatedCostUsd: 0 });
    await engine.finishRecording();
    await clock.advance(5_000);
    expect(engine.usage()).toEqual({ elapsedMs: 7_000, estimatedCostUsd: 0.0045 });
  });

  it('finishes a recording at the length limit', async () => {
    const { engine, target, clock } = await startExact();
    await engine.record();
    await clock.advance(10 * 60_000);
    await settle();
    expect(target.sent).toHaveLength(1);
    expect(engine.getSnapshot().phase).toBe('ready');
  });
});
