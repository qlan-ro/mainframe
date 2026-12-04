import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ProviderQuota } from '@qlan-ro/mainframe-types';
import { resetQuota, useQuotaStore } from '@/store/quota';
import { SidebarUsage } from '../SidebarUsage';

const HOUR = 3_600_000;

function quota(short: number, weekly: number): ProviderQuota {
  const now = Date.now();
  return {
    status: 'ok',
    observedAt: now,
    session: { kind: 'session', usedPercent: short, resetsAt: now + 2.5 * HOUR },
    weekly: { kind: 'weekly', usedPercent: weekly, resetsAt: now + 72 * HOUR },
    modelWindows: [],
  };
}

const { refreshQuota } = vi.hoisted(() => ({ refreshQuota: vi.fn() }));
vi.mock('@/lib/api/quota', () => ({ refreshQuota }));

afterEach(() => {
  refreshQuota.mockReset();
  resetQuota();
});

it.each([
  [32, 79, '5h', '32%'],
  [32, 80, 'Weekly', '80%'],
  [90, 85, '5h', '90%'],
  [85, 90, 'Weekly', '90%'],
])('shows the right window for short %i and weekly %i', (short, weekly, label, percent) => {
  useQuotaStore.setState({ seeded: true, byId: { claude: quota(short, weekly) } });
  render(<SidebarUsage />);
  const row = screen.getByText('Claude').closest('summary');
  expect(row).toHaveTextContent(label);
  expect(row).toHaveTextContent(percent);
  expect(row).toHaveTextContent(/\d+[dh] \d+[hm]/);
  expect(row).not.toHaveTextContent(/resets in/i);
});

it('gives each provider and Usage an independent disclosure', () => {
  useQuotaStore.setState({ seeded: true, byId: { claude: quota(32, 45), codex: quota(22, 32) } });
  render(<SidebarUsage />);
  const usage = screen.getByText('Usage');
  const claude = screen.getByText('Claude').closest('summary');
  const codex = screen.getByText('Codex').closest('summary');
  expect(claude?.parentElement).not.toHaveAttribute('open');
  claude?.click();
  expect(claude?.parentElement).toHaveAttribute('open');
  expect(codex?.parentElement).not.toHaveAttribute('open');
  codex?.click();
  expect(codex?.parentElement).toHaveAttribute('open');
  expect(claude?.parentElement).toHaveAttribute('open');
  usage.click();
  expect(usage.parentElement).not.toHaveAttribute('open');
});

it('uses the fullest weekly model limit in the collapsed provider row', () => {
  const claude = quota(30, 82);
  claude.modelWindows = [
    { kind: 'weekly-model', label: 'Fable', usedPercent: 95, resetsAt: claude.observedAt + 72 * HOUR },
  ];
  useQuotaStore.setState({ seeded: true, byId: { claude } });
  render(<SidebarUsage />);
  const row = screen.getByText('Claude').closest('summary');
  expect(row).toHaveTextContent('Weekly95%');
  expect(row?.parentElement).not.toHaveAttribute('open');
  expect(screen.getByText('Weekly · Fable')).toBeInTheDocument();
});

it('recovers unknown Codex usage through a manual refresh', async () => {
  useQuotaStore.setState({ seeded: true });
  refreshQuota.mockImplementation(async (id: string) => (id === 'codex' ? quota(42, 60) : null));
  render(<SidebarUsage />);
  expect(screen.getByText('Codex').parentElement).toHaveTextContent('Quota unknown');

  const refresh = screen.getByRole('button', { name: 'Refresh usage' });
  fireEvent.click(refresh);
  expect(refresh).toBeDisabled();

  await waitFor(() => expect(refresh).toBeEnabled());
  expect(refreshQuota).toHaveBeenCalledWith('codex');
  expect(screen.getByText('Codex').closest('summary')).toHaveTextContent('42%');
});
