import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ProviderQuota, QuotaWindow } from '@qlan-ro/mainframe-types';
import { resetQuota, useQuotaStore } from '@/store/quota';
import { UsagePill } from '../UsagePill';

const NOW = 1_752_750_000_000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const { refreshQuota } = vi.hoisted(() => ({ refreshQuota: vi.fn() }));
vi.mock('@/lib/api/quota', () => ({ refreshQuota }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  resetQuota();
});
afterEach(() => vi.useRealTimers());

const used = <K extends QuotaWindow['kind']>(kind: K, usedPercent: number, resetsIn: number, label?: string) => ({
  kind,
  usedPercent,
  resetsAt: NOW + resetsIn,
  label,
});
const quota = (session?: QuotaWindow, weekly?: QuotaWindow, models: QuotaWindow[] = [], age = 0): ProviderQuota =>
  ({ status: 'ok', observedAt: NOW - age, session, weekly, modelWindows: models }) as ProviderQuota;
const show = (byId: Record<string, ProviderQuota>) => {
  useQuotaStore.setState({ seeded: true, byId });
  render(<UsagePill />);
};
const pill = () => screen.getByTestId('sidebar-usage');
/** The limits open above the pill. */
const open = (byId: Record<string, ProviderQuota>) => {
  show(byId);
  fireEvent.click(pill());
};
const details = () => within(screen.getByRole('dialog'));
const row = (provider: string) => details().getByText(provider).closest('section')!;
/** The group's first line names it, and the columns in the first group. */
const limits = (provider: string) =>
  [...screen.getByRole('group', { name: `${provider} limits`, hidden: true }).children].map((item) => item.textContent);

it.each([
  [32, 74, [], '32% 5-hour Resets in 2h 30m'],
  [32, 75, [], '75% Weekly Resets in 3d 0h'],
  [90, 85, [], '90% 5-hour Resets in 2h 30m Full in 17m'],
  [85, 90, [], '85% 5-hour Resets in 2h 30m Full in 27m'],
  [100, 90, [], '100% 5-hour Resets in 2h 30m'],
  [30, 82, [95], '95% Weekly · Fable Resets in 6d 0h Full in 1h 16m'],
])('sums up short %i, weekly %i and model limits %j as %s', (short, weekly, models, summary) => {
  const modelWindows = models.map((percent) => used('weekly-model', percent, 6 * DAY, 'Fable'));
  open({ claude: quota(used('session', short, 2.5 * HOUR), used('weekly', weekly, 3 * DAY), modelWindows) });
  expect(pill()).toHaveAccessibleName(`Claude ${summary}`);
});

it('names each limit of the footer in its tooltip, and puts the time beside the fullest', async () => {
  show({
    claude: quota(undefined, used('weekly', 22, 4 * DAY)),
    codex: quota(undefined, used('weekly', 66, 4 * DAY + HOUR)),
  });
  expect(pill().querySelector('[title]')).toBeNull();
  expect(screen.getByText('66%').parentElement).toHaveTextContent('66%4d 1h');
  fireEvent.focus(pill());
  const tooltip = await screen.findByRole('tooltip');
  expect(tooltip).toHaveTextContent('Claude · Weekly22%Codex · Weekly66%Resets in 4d 1h');
});

it('opens with the focus on the panel, so no button shows its tooltip', () => {
  open({ codex: quota(undefined, used('weekly', 17, DAY)) });
  expect(screen.getByRole('dialog')).toHaveFocus();
  expect(screen.queryByRole('tooltip')).toBeNull();
});

it('lists the live limits of each provider, smallest window first, rounded, and flagged once 12 minutes old', () => {
  const models = [used('weekly-model', 59, 6 * DAY, 'Fable'), used('weekly-model', 60, 6 * DAY)];
  open({
    codex: quota(used('session', 1, 0), used('weekly', 17, 9 * MINUTE), [], 12 * MINUTE),
    claude: quota(
      used('session', 41.4, 2 * HOUR + 10 * MINUTE),
      used('weekly', 41.7, 4 * DAY),
      models,
      12 * MINUTE - 1,
    ),
  });
  expect(screen.getAllByTestId(/^usage-provider-/).map((provider) => provider.dataset.testid)).toEqual([
    'usage-provider-claude',
    'usage-provider-codex',
  ]);
  expect(limits('Claude')).toEqual([
    'ClaudeUsedResets in',
    '5-hour41%2h 10m',
    'Weekly42%4d 0h',
    'Weekly · Fable59%6d 0hFull in 16h 41m at this pace',
    'Weekly · model60%6d 0hFull in 16h 0m at this pace',
  ]);
  expect(limits('Codex')).toEqual(['CodexStale', 'Weekly17%9m']);
});

it('opens the limits from the pill, shows every provider, and closes again', async () => {
  show({ claude: quota(used('session', 32, HOUR)), codex: quota(used('session', 22, HOUR)) });
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(pill());
  expect(screen.getByRole('dialog', { name: 'Usage' })).toBeInTheDocument();
  expect(screen.getByRole('group', { name: 'Claude limits' })).toBeVisible();
  expect(screen.getByRole('group', { name: 'Codex limits' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('says when usage is loading, unknown or expired, and recovers it through a manual refresh', async () => {
  refreshQuota.mockImplementation(async (id) => (id === 'codex' ? quota(used('session', 42, HOUR)) : null));
  render(<UsagePill />);
  expect(pill()).toHaveTextContent('Loading usage');
  fireEvent.click(pill());
  act(() => useQuotaStore.setState({ seeded: true, byId: { claude: quota(used('session', 50, -HOUR)) } }));
  expect(details().getByText('Claude').parentElement).toHaveTextContent('Quota unknown');
  expect(details().getByText('Codex').parentElement).toHaveTextContent('Quota unknown');

  const refresh = screen.getByRole('button', { name: 'Refresh usage' });
  fireEvent.click(refresh);
  expect(refresh).toBeDisabled();
  await waitFor(() => expect(refresh).toBeEnabled());
  expect(row('Codex')).toHaveTextContent('42%');
  expect(details().getByText('Claude').parentElement).toHaveTextContent('Quota unknown');
});

it.each([
  ['a weekly limit ahead of a quiet short one', { claude: ['5-hour', 12, 5 * DAY, 70] }, 'Full in 20h 35m', '70%'],
  [
    'the limit that runs out first, of any provider',
    { claude: ['5-hour', 12, 5 * DAY, 70], codex: ['5-hour', 60, 5 * DAY, 20] },
    'Full in 1h 0m',
    '70%60%',
  ],
] as const)('warns in the footer about %s', (_what, given, forecast, chips) => {
  show(
    Object.fromEntries(
      Object.entries(given).map(([id, [, short, resets, weekly]]) => [
        id,
        quota(used('session', short, 3.5 * HOUR), used('weekly', weekly, resets)),
      ]),
    ),
  );
  expect(pill()).toHaveTextContent(chips + forecast);
});

it('keeps healthy providers visible next to a forecast and suppresses stale forecasts', () => {
  show({ claude: quota(used('session', 90, 2 * HOUR)), codex: quota(used('session', 20, HOUR)) });
  expect(pill()).toHaveTextContent('90%Full in 20m20%');
  act(() =>
    useQuotaStore.setState({ byId: { claude: quota(used('session', 90, 2 * HOUR), undefined, [], 12 * MINUTE) } }),
  );
  expect(pill()).not.toHaveTextContent('Full');
  expect(pill()).toHaveAccessibleName(/Stale/);
});

it('updates the folded row when the available limits change and falls back when none remain', () => {
  show({ claude: quota(used('session', 32, HOUR)) });
  const summary = pill();
  act(() => useQuotaStore.setState({ byId: { codex: quota(used('weekly', 80, DAY)) } }));
  expect(summary).toHaveAccessibleName(/Codex.*80%.*Weekly/);
  act(() => useQuotaStore.setState({ byId: {} }));
  expect(summary).toHaveAccessibleName(/Usage.*unknown/i);
  act(() => resetQuota());
  expect(summary).toHaveAccessibleName(/Loading usage/i);
});

it('shows both Google pools and highlights an urgent secondary five-hour limit', () => {
  open({
    agy: quota(used('session', 12, HOUR, 'Gemini'), used('weekly', 8, DAY, 'Gemini'), [
      used('session', 91, HOUR, 'Claude & GPT'),
      used('weekly-model', 9, DAY, 'Claude & GPT'),
    ]),
  });

  expect(limits('Google Gemini')).toEqual(['Google · GeminiUsedResets in', '5-hour12%1h 0m', 'Weekly8%1d 0h']);
  expect(limits('Google Claude & GPT')).toEqual([
    'Google · Claude & GPT',
    '5-hour91%1h 0mFull in 24m at this pace',
    'Weekly9%1d 0h',
  ]);
  expect(pill()).toHaveAccessibleName(/Google.*91%.*5-hour.*Claude & GPT/);
});

it('shows only the chosen provider in the picker and opens every limit', () => {
  useQuotaStore.setState({
    seeded: true,
    byId: { claude: quota(used('session', 32, HOUR), used('weekly', 61, DAY)), codex: quota(used('session', 5, HOUR)) },
  });
  render(<UsagePill provider="claude" />);
  const picker = screen.getByTestId('picker-usage');
  expect(picker).toHaveAccessibleName(/Claude.*32%.*61%/);
  expect(picker).not.toHaveAccessibleName(/Codex/);
  fireEvent.click(picker);
  expect(screen.getByRole('group', { name: 'Codex limits' })).toHaveTextContent('5%');
});
