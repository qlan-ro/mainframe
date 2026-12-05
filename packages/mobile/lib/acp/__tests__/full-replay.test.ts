import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FullReplayRetry } from '../full-replay';

/** A replay whose settlement each test drives by hand. */
function deferredReplay() {
  const calls: Array<{ resolve: () => void; reject: (error: Error) => void }> = [];
  const replay = vi.fn(
    () =>
      new Promise<void>((resolve, reject) => {
        calls.push({ resolve, reject: (error) => reject(error) });
      }),
  );
  return { replay, calls };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('FullReplayRetry resync', () => {
  it('runs the replay once per resync', async () => {
    const { replay, calls } = deferredReplay();
    const retry = new FullReplayRetry(replay, () => 'chat_1');

    retry.requestResync();
    calls[0]!.resolve();
    await vi.advanceTimersByTimeAsync(0);
    retry.requestResync();

    expect(replay).toHaveBeenCalledTimes(2);
  });

  it('drops a resync that arrives while a replay is in flight', () => {
    const { replay } = deferredReplay();
    const retry = new FullReplayRetry(replay, () => 'chat_1');

    retry.requestResync();
    retry.requestResync();
    retry.requestResync();

    expect(replay).toHaveBeenCalledTimes(1);
  });

  it('drops a resync while a retry is armed', async () => {
    const { replay, calls } = deferredReplay();
    const retry = new FullReplayRetry(replay, () => 'chat_1');

    retry.requestResync();
    calls[0]!.reject(new Error('daemon said no'));
    await vi.advanceTimersByTimeAsync(0);
    retry.requestResync();

    expect(replay).toHaveBeenCalledTimes(1);
  });
});

describe('FullReplayRetry backoff', () => {
  it('retries one second after the first failure', async () => {
    const { replay, calls } = deferredReplay();
    const retry = new FullReplayRetry(replay, () => 'chat_1');

    retry.requestResync();
    calls[0]!.reject(new Error('boom'));
    await vi.advanceTimersByTimeAsync(999);
    expect(replay).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(replay).toHaveBeenCalledTimes(2);
  });

  it('doubles the delay up to the 30-second cap and then gives up', async () => {
    const { replay, calls } = deferredReplay();
    const retry = new FullReplayRetry(replay, () => 'chat_1');
    const delays = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000];

    retry.requestResync();
    for (const [index, delay] of delays.entries()) {
      calls[index]!.reject(new Error('boom'));
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(replay).toHaveBeenCalledTimes(index + 1);
      await vi.advanceTimersByTimeAsync(1);
    }

    expect(replay).toHaveBeenCalledTimes(7);

    calls[6]!.reject(new Error('boom'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(replay).toHaveBeenCalledTimes(7);
  });

  it('ignores a resync after the give-up', async () => {
    const { replay, calls } = deferredReplay();
    const retry = new FullReplayRetry(replay, () => 'chat_1');

    retry.requestResync();
    for (const delay of [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 0]) {
      calls[calls.length - 1]!.reject(new Error('boom'));
      await vi.advanceTimersByTimeAsync(delay);
    }
    retry.requestResync();

    expect(replay).toHaveBeenCalledTimes(7);
  });

  it('reset() revives a given-up retry and restarts the backoff at one second', async () => {
    const { replay, calls } = deferredReplay();
    const retry = new FullReplayRetry(replay, () => 'chat_1');

    retry.requestResync();
    for (const delay of [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 0]) {
      calls[calls.length - 1]!.reject(new Error('boom'));
      await vi.advanceTimersByTimeAsync(delay);
    }
    retry.reset();
    retry.requestResync();
    expect(replay).toHaveBeenCalledTimes(8);

    calls[7]!.reject(new Error('boom'));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(replay).toHaveBeenCalledTimes(9);
  });

  it('starts the next failure streak at one second after a success', async () => {
    const { replay, calls } = deferredReplay();
    const retry = new FullReplayRetry(replay, () => 'chat_1');

    retry.requestResync();
    calls[0]!.reject(new Error('boom'));
    await vi.advanceTimersByTimeAsync(1_000);
    calls[1]!.resolve();
    await vi.advanceTimersByTimeAsync(0);

    retry.requestResync();
    calls[2]!.reject(new Error('boom'));
    await vi.advanceTimersByTimeAsync(999);
    expect(replay).toHaveBeenCalledTimes(3);

    await vi.advanceTimersByTimeAsync(1);
    expect(replay).toHaveBeenCalledTimes(4);
  });

  it('cancel() disarms the armed retry', async () => {
    const { replay, calls } = deferredReplay();
    const retry = new FullReplayRetry(replay, () => 'chat_1');

    retry.requestResync();
    calls[0]!.reject(new Error('boom'));
    await vi.advanceTimersByTimeAsync(0);
    retry.cancel();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(replay).toHaveBeenCalledTimes(1);
  });
});

describe('FullReplayRetry wipe', () => {
  it('runs immediately when nothing is in flight', () => {
    const { replay } = deferredReplay();
    const retry = new FullReplayRetry(replay, () => 'chat_1');

    retry.requestWipe();

    expect(replay).toHaveBeenCalledTimes(1);
  });

  it('runs once after the in-flight replay settles, however many wipes arrived', async () => {
    const { replay, calls } = deferredReplay();
    const retry = new FullReplayRetry(replay, () => 'chat_1');

    retry.requestResync();
    retry.requestWipe();
    retry.requestWipe();
    expect(replay).toHaveBeenCalledTimes(1);

    calls[0]!.resolve();
    await vi.advanceTimersByTimeAsync(0);

    expect(replay).toHaveBeenCalledTimes(2);
  });

  it('supersedes an armed retry instead of waiting it out', async () => {
    const { replay, calls } = deferredReplay();
    const retry = new FullReplayRetry(replay, () => 'chat_1');

    retry.requestResync();
    calls[0]!.reject(new Error('boom'));
    await vi.advanceTimersByTimeAsync(0);
    retry.requestWipe();
    expect(replay).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(replay).toHaveBeenCalledTimes(2);
  });

  it('revives a given-up retry', async () => {
    const { replay, calls } = deferredReplay();
    const retry = new FullReplayRetry(replay, () => 'chat_1');

    retry.requestResync();
    for (const delay of [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 0]) {
      calls[calls.length - 1]!.reject(new Error('boom'));
      await vi.advanceTimersByTimeAsync(delay);
    }
    retry.requestWipe();

    expect(replay).toHaveBeenCalledTimes(8);
  });
});
