import { describe, expect, it } from 'vitest';
import { compactElapsedMs, compactElapsedTicks, formatCompactElapsed } from '../compact-timing';
import { formatDurationMs } from '../../format-duration';
import { turnDuration } from '../turn-timing';

describe("a step's elapsed time", () => {
  it('runs from the supplied start while running, and freezes at the supplied completion', () => {
    expect(compactElapsedMs({ startedAt: 1000 }, true, 6000)).toBe(5000);
    expect(compactElapsedMs({ startedAt: 1000, completedAt: 4000 }, false, 9000)).toBe(3000);
    expect(compactElapsedMs({ startedAt: 1000, completedAt: 4000 }, false, 99_000)).toBe(3000);
  });

  it('shows no number without trustworthy timing', () => {
    expect(compactElapsedMs(undefined, true, 5000)).toBeUndefined();
    expect(compactElapsedMs({ startedAt: -1 }, true, 5000)).toBeUndefined();
    expect(compactElapsedMs({ startedAt: 9000 }, true, 5000)).toBeUndefined();
    expect(compactElapsedMs({ startedAt: 1000, completedAt: 500 }, false, 5000)).toBeUndefined();
    expect(compactElapsedMs({ startedAt: 1000 }, false, 5000)).toBeUndefined();
  });

  it('falls back to a Codex-reported duration for a finished call only', () => {
    expect(compactElapsedMs(undefined, false, 5000, 2500)).toBe(2500);
    expect(compactElapsedMs(undefined, true, 5000, 2500)).toBeUndefined();
  });

  it('ticks only while the clock still moves the value', () => {
    expect(compactElapsedTicks({ startedAt: 1 }, true, 5)).toBe(true);
    expect(compactElapsedTicks({ startedAt: 1 }, false, 5)).toBe(false);
    expect(compactElapsedTicks({ startedAt: 1, completedAt: 3 }, false, 5)).toBe(false);
    expect(compactElapsedTicks({ startedAt: 1, completedAt: 9 }, false, 5)).toBe(true);
    expect(compactElapsedTicks(undefined, true, 5)).toBe(false);
  });

  it('formats as minutes and seconds, and a sub-second interval as 0:00', () => {
    expect(formatCompactElapsed(499)).toBe('0:00');
    expect(formatCompactElapsed(65_000)).toBe('1:05');
  });
});

describe("a provider turn's duration", () => {
  it('prefers the reported duration, then the interval, and counts a running turn only when asked', () => {
    expect(turnDuration({ durationMs: 8940 }, false, 0)).toBe(8940);
    expect(turnDuration({ startedAtMs: 1000, completedAtMs: 4000 }, false, 9000)).toBe(3000);
    expect(turnDuration({ startedAtMs: 1000 }, false, 9000)).toBeUndefined();
    expect(turnDuration({ startedAtMs: 1000 }, true, 9000)).toBe(8000);
    expect(turnDuration(undefined, true, 9000)).toBeUndefined();
  });

  it('reads as the turn does after it lands', () => {
    expect(formatDurationMs(8940)).toBe('8.94s');
    expect(formatDurationMs(125_000)).toBe('2m 05s');
  });
});
