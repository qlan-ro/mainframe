import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ProviderQuota, QuotaWindow } from '@qlan-ro/mainframe-types';
import { resetQuota, useQuotaStore } from '@/store/quota';
import { SidebarUsage } from '../SidebarUsage';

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
  render(<SidebarUsage />);
};
const row = (provider: string) => screen.getByText(provider).closest('summary')!;
const limits = (provider: string) =>
  [...screen.getByRole('group', { name: `${provider} limits`, hidden: true }).children].map((item) => item.textContent);

it.each([
  [32, 79, [], '5h32%2h 30m'],
  [32, 80, [], 'Weekly80%3d 0h'],
  [90, 85, [], '5h90%2h 30m'],
  [85, 90, [], 'Weekly90%3d 0h'],
  [30, 82, [95], 'Weekly95%6d 0h'],
])('sums up short %i%%, weekly %i%% and model limits %j as %s', (short, weekly, models, summary) => {
  const modelWindows = models.map((percent) => used('weekly-model', percent, 6 * DAY, 'Fable'));
  show({ claude: quota(used('session', short, 2.5 * HOUR), used('weekly', weekly, 3 * DAY), modelWindows) });
  expect(row('Claude')).toHaveTextContent(`Claude${summary}`);
});

it('lists the live limits of each provider, smallest window first, rounded, and flagged once 12 minutes old', () => {
  const models = [used('weekly-model', 59, 6 * DAY, 'Fable'), used('weekly-model', 60, 6 * DAY)];
  show({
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
    'Short5h41%2h 10m',
    'Weekly totalWeekly42%4d 0h',
    'ModelWeekly · Fable59%6d 0h',
    'ModelWeekly · model60%6d 0h',
  ]);
  expect(limits('Codex')).toEqual(['Weekly totalWeekly17%9mStale']);
});

it('folds each provider and the whole section on its own', () => {
  show({ claude: quota(used('session', 32, HOUR)), codex: quota(used('session', 22, HOUR)) });
  const open = () => ['Usage', 'Claude', 'Codex'].map((name) => screen.getByText(name).closest('details')!.open);
  expect(open()).toEqual([true, false, false]);
  row('Claude').click();
  expect(open()).toEqual([true, true, false]);
  row('Codex').click();
  expect(open()).toEqual([true, true, true]);
  row('Usage').click();
  expect(open()).toEqual([false, true, true]);
});

it('says when usage is loading, unknown or expired, and recovers it through a manual refresh', async () => {
  refreshQuota.mockImplementation(async (id) => (id === 'codex' ? quota(used('session', 42, HOUR)) : null));
  render(<SidebarUsage />);
  expect(screen.getByText('Loading usage')).toBeInTheDocument();
  act(() => useQuotaStore.setState({ seeded: true, byId: { claude: quota(used('session', 50, -HOUR)) } }));
  expect(screen.getByText('Claude').parentElement).toHaveTextContent('Quota unknown');
  expect(screen.getByText('Codex').parentElement).toHaveTextContent('Quota unknown');

  const refresh = screen.getByRole('button', { name: 'Refresh usage' });
  fireEvent.click(refresh);
  expect(refresh).toBeDisabled();
  await waitFor(() => expect(refresh).toBeEnabled());
  expect(row('Codex')).toHaveTextContent('42%');
  expect(screen.getByText('Claude').parentElement).toHaveTextContent('Quota unknown');
});
