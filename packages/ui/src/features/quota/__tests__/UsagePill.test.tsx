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
const row = (provider: string) => details().getByText(provider).closest('summary')!;
const limits = (provider: string) =>
  [...screen.getByRole('group', { name: `${provider} limits`, hidden: true }).children].map((item) => item.textContent);

it.each([
  [32, 74, [], '32%5-hourResets in 2h 30m'],
  [32, 75, [], '75%WeeklyResets in 3d 0h'],
  [90, 85, [], '90%5-hourResets in 2h 30m'],
  [85, 90, [], '90%WeeklyResets in 3d 0h'],
  [30, 82, [95], '95%WeeklyResets in 6d 0h'],
])('sums up short %i%%, weekly %i%% and model limits %j as %s', (short, weekly, models, summary) => {
  const modelWindows = models.map((percent) => used('weekly-model', percent, 6 * DAY, 'Fable'));
  open({ claude: quota(used('session', short, 2.5 * HOUR), used('weekly', weekly, 3 * DAY), modelWindows) });
  expect(row('Claude')).toHaveTextContent(`Claude${summary}`);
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
    'Short41%5-hourResets in 2h 10m',
    'Weekly total42%WeeklyResets in 4d 0h',
    'Model59%Weekly · FableResets in 6d 0h',
    'Model60%Weekly · modelResets in 6d 0h',
  ]);
  expect(limits('Codex')).toEqual(['Weekly total17%Weekly · StaleResets in 9m']);
});

it('opens the limits from the pill, folds each provider on its own, and closes again', async () => {
  show({ claude: quota(used('session', 32, HOUR)), codex: quota(used('session', 22, HOUR)) });
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(pill());
  expect(screen.getByRole('dialog', { name: 'Usage' })).toBeInTheDocument();
  const unfolded = () =>
    ['claude', 'codex'].filter((id) => screen.getByTestId(`usage-provider-${id}`).hasAttribute('open'));
  expect(unfolded()).toEqual([]);
  row('Codex').click();
  expect(unfolded()).toEqual(['codex']);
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

it('rolls each provider main limit every five seconds when healthy and pauses on hover', () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: NOW });
  show({
    claude: quota(used('session', 45, 2 * HOUR), used('weekly', 12, 4 * DAY), [used('weekly-model', 16, DAY, 'Fable')]),
    codex: quota(used('session', 5, -HOUR), used('weekly', 23, 3 * DAY), [], 12 * MINUTE),
  });
  const summary = pill();
  const advance = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  advance(4999);
  expect(summary).toHaveAccessibleName(/Claude.*5-hour.*45%.*2h 0m/);
  advance(1);
  expect(summary).toHaveAccessibleName(/Codex.*Weekly.*23%.*stale/i);
  const codex = screen.getByTitle(/Codex Weekly 23%/);
  fireEvent.pointerOver(codex);
  advance(5000);
  expect(summary).toHaveAccessibleName(/Codex.*Weekly.*23%/);
  fireEvent.pointerOut(codex);
  advance(5000);
  expect(summary).toHaveAccessibleName(/Claude.*5-hour.*45%/);
});

it('focuses collapsed Usage on limits near exhaustion and rolls only those, highest first', () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: NOW });
  show({
    claude: quota(used('session', 90, 2 * HOUR), used('weekly', 1, 4 * DAY)),
    codex: quota(used('session', 20, HOUR), used('weekly', 5, 3 * DAY)),
  });
  const summary = pill();
  const advance = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  expect(summary).toHaveAccessibleName(/Claude.*5-hour.*90%/);
  advance(10_000);
  expect(summary).toHaveAccessibleName(/Claude.*5-hour.*90%/);

  act(() =>
    useQuotaStore.setState({
      byId: {
        claude: quota(used('session', 90, 2 * HOUR), used('weekly', 80, 4 * DAY)),
        codex: quota(used('session', 95, HOUR), used('weekly', 5, 3 * DAY)),
      },
    }),
  );
  expect(summary).toHaveAccessibleName(/Codex.*5-hour.*95%/);
  advance(5000);
  expect(summary).toHaveAccessibleName(/Claude.*5-hour.*90%/);
  advance(5000);
  expect(summary).toHaveAccessibleName(/Claude.*Weekly.*80%/);
  advance(5000);
  expect(summary).toHaveAccessibleName(/Codex.*5-hour.*95%/);
});

it('updates the folded row when the available limits change and falls back when none remain', () => {
  show({ claude: quota(used('session', 32, HOUR)) });
  const summary = pill();
  act(() => useQuotaStore.setState({ byId: { codex: quota(used('weekly', 80, DAY)) } }));
  expect(summary).toHaveAccessibleName(/Codex.*Weekly.*80%/);
  act(() => useQuotaStore.setState({ byId: {} }));
  expect(summary).toHaveAccessibleName(/Usage.*unknown/i);
  act(() => resetQuota());
  expect(summary).toHaveAccessibleName(/Loading usage/i);
});

it('shows both Google pools and rotates an urgent secondary five-hour limit', () => {
  open({
    agy: quota(used('session', 12, HOUR, 'Gemini'), used('weekly', 8, DAY, 'Gemini'), [
      used('session', 91, HOUR, 'Claude & GPT'),
      used('weekly-model', 9, DAY, 'Claude & GPT'),
    ]),
  });
  expect(row('Google')).toHaveTextContent('91%5-hour · Claude & GPT');
  expect(limits('Google')).toEqual([
    'Gemini12%5-hourResets in 1h 0m',
    'Gemini8%WeeklyResets in 1d 0h',
    'Claude & GPT91%5-hourResets in 1h 0m',
    'Claude & GPT9%WeeklyResets in 1d 0h',
  ]);
  expect(pill()).toHaveAccessibleName(/Google.*5-hour.*Claude & GPT.*91%/);
});
