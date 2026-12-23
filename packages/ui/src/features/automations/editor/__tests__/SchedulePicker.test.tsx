import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import type { SchedulePattern, ScheduleTrigger } from '../../contract';
import { SchedulePicker } from '../SchedulePicker';

const trigger = (schedule: SchedulePattern): ScheduleTrigger => ({
  id: 't1',
  kind: 'schedule',
  schedule,
  onMissed: 'skip',
});

function setup(schedule: SchedulePattern) {
  const onChange = vi.fn();
  function Host() {
    const [value, setValue] = useState(trigger(schedule));
    return (
      <SchedulePicker
        trigger={value}
        onChange={(next) => {
          onChange(next);
          setValue(next);
        }}
        testId="sched"
      />
    );
  }
  render(<Host />);
  return onChange;
}

const field = (id: string) => screen.getByTestId(`sched-${id}`);
const click = (id: string) => userEvent.click(field(id));

const DAILY: SchedulePattern = { type: 'daily', at: '09:00' };
const UNLISTED: SchedulePattern = { type: 'daily', at: '07:15' };
const WEEKDAYS: SchedulePattern = { type: 'weekdays', at: '07:15' };
const MONDAYS: Extract<SchedulePattern, { type: 'weekly' }> = { type: 'weekly', days: [1], at: '07:15' };
const ONCE: SchedulePattern = { type: 'once', at: '2026-08-01T14:00' };

it.each<[string, SchedulePattern, string, string, string, SchedulePattern | null, string]>([
  ['a time no preset offers', UNLISTED, 'at', '07:15', 'Every day at 07:15', null, 'Every day at 07:15'],
  ['a one-off', ONCE, 'once-at', '2026-08-01T14:00', 'Once on 2026-08-01 at 14:00', DAILY, 'Every day at 09:00'],
])(
  'opens %s in the mode that can edit it, and Preset mode always shows a recurring pattern',
  async (_name, pattern, input, value, summary, saved, preset) => {
    const onChange = setup(pattern);
    expect(field(input)).toHaveValue(value);
    expect(field('summary')).toHaveTextContent(summary);

    await click('mode-preset');
    expect(onChange.mock.calls).toEqual(saved ? [[trigger(saved)]] : []);
    expect(field('preset')).toHaveTextContent(preset);
  },
);

type Edit = string | [input: string, value: string];
it.each<[string, SchedulePattern, Edit[], SchedulePattern | null, [string, string]]>([
  ['switching to Custom keeps a recurring pattern', DAILY, ['mode-custom'], null, ['at', '09:00']],
  [
    'switching a one-off to Custom keeps its time of day',
    ONCE,
    ['mode-custom'],
    { type: 'daily', at: '14:00' },
    ['at', '14:00'],
  ],
  [
    'switching every-N-hours to Custom falls back to a daily time',
    { type: 'every_n_hours', n: 6 },
    ['mode-custom'],
    DAILY,
    ['at', '09:00'],
  ],
  ['Weekly starts with a day', UNLISTED, ['frequency', 'frequency-option-weekly'], MONDAYS, ['at', '07:15']],
  [
    'a picked weekday joins the others in order',
    { ...MONDAYS, days: [3] },
    ['day-1'],
    { ...MONDAYS, days: [1, 3] },
    ['at', '07:15'],
  ],
  ['the last weekday stays, or it would never fire', MONDAYS, ['day-1'], null, ['at', '07:15']],
  [
    'editing the time keeps the frequency',
    WEEKDAYS,
    [['at', '08:30']],
    { type: 'weekdays', at: '08:30' },
    ['at', '08:30'],
  ],
  ['clearing the time keeps the last valid one', WEEKDAYS, [['at', '']], null, ['at', '07:15']],
  [
    'a picked moment saves a one-off',
    ONCE,
    [['once-at', '2026-08-02T10:30']],
    { type: 'once', at: '2026-08-02T10:30' },
    ['once-at', '2026-08-02T10:30'],
  ],
])('%s', async (_name, from, edits, saved, [input, shown]) => {
  const onChange = setup(from);
  for (const edit of edits) {
    // fireEvent for the time inputs: userEvent types into native segments jsdom does not implement.
    if (typeof edit === 'string') await click(edit);
    else fireEvent.change(field(edit[0]), { target: { value: edit[1] } });
  }
  expect(onChange.mock.calls).toEqual(saved ? [[trigger(saved)]] : []);
  expect(field(input)).toHaveValue(shown);
});

afterEach(() => vi.useRealTimers());

it.each([
  ['in the same day', new Date(2026, 7, 1, 13, 20), '2026-08-01T14:00'],
  ['across midnight and a year end', new Date(2026, 11, 31, 23, 0), '2027-01-01T00:00'],
])('One-off starts at the next full hour %s', async (_name, now, at) => {
  vi.useFakeTimers({ now, toFake: ['Date'] });
  const onChange = setup(UNLISTED);
  await click('mode-once');
  expect(onChange).toHaveBeenLastCalledWith(trigger({ type: 'once', at }));
  expect(field('once-at')).toHaveValue(at);

  await click('mode-custom');
  expect(onChange).toHaveBeenLastCalledWith(trigger(UNLISTED));
});

it('an emptied one-off date is an error, not the date before it', async () => {
  const onChange = setup(ONCE);
  fireEvent.change(field('once-at'), { target: { value: '' } });
  expect(onChange).toHaveBeenLastCalledWith(trigger({ type: 'once', at: '' }));
  expect(field('once-at')).toHaveAccessibleDescription('Pick a date and time.');
  expect(screen.queryByTestId('sched-summary')).not.toBeInTheDocument();
});

it('offers only every-N-hours presets that divide a day, and saves the one picked', async () => {
  const onChange = setup(DAILY);
  expect(field('preset')).toHaveTextContent('Every day at 09:00');
  await click('preset');
  const hourly = screen.getAllByRole('option').filter((option) => /hour/.test(option.textContent!));
  expect(hourly.map((option) => option.textContent)).toEqual(['Every 4 hours', 'Every 6 hours', 'Every 12 hours']);
  await click('preset-option-every-4-hours');
  expect(onChange).toHaveBeenCalledExactlyOnceWith(trigger({ type: 'every_n_hours', n: 4 }));
});

it('switching on the missed-run policy saves it, under the same label either way', async () => {
  const onChange = setup(DAILY);
  const missed = () => screen.getByRole('switch', { name: 'If my Mac was off, run when it starts' });
  expect(missed()).not.toBeChecked();
  await click('onmissed');
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...trigger(DAILY), onMissed: 'run_once' });
  expect(missed()).toBeChecked();
});
