import { expect, it, vi } from 'vitest';
import { describeNextRuns, formatDate, formatNextRun, formatTimeOfDay } from '../moments';

const NOW = new Date(2026, 11, 26, 12, 0).getTime();
const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 0).getTime();
const clock = (hour: number) =>
  new Date(2026, 0, 1, hour, 0).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

it.each([
  ['tomorrow', at(27, 10), `Sun ${clock(10)}`],
  ['six days on', at(32, 10), `Fri ${clock(10)}`],
  ['a week on, where the weekday alone would mean today', at(33, 10), `Jan 2 ${clock(10)}`],
])('a run %s', (_name, run, text) => {
  expect(formatNextRun(run, NOW)).toBe(text);
});

it.each([
  ['today', [at(26, 16)], `Next run today at ${clock(16)}`],
  ['tomorrow', [at(27, 9)], `Next run tomorrow at ${clock(9)}`],
  ['later this week', [at(29, 9)], `Next run Tue at ${clock(9)}`],
  ['every few hours', [at(26, 16), at(26, 20)], `Next run today at ${clock(16)}, then ${clock(20)}`],
])('says when a schedule runs %s', (_name, runs, text) => {
  expect(describeNextRuns(runs, NOW)).toBe(text);
});

it('shows a saved time and date the way the rest of the app does, and a broken one as it is', () => {
  expect(formatTimeOfDay('21:05')).toBe(
    new Date(2026, 0, 1, 21, 5).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
  );
  expect(formatTimeOfDay('soon')).toBe('soon');
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  expect(formatDate('2026-08-01')).toBe('Sat, Aug 1');
  expect(formatDate('2027-01-09')).toBe('Sat, Jan 9, 2027');
  vi.useRealTimers();
});
