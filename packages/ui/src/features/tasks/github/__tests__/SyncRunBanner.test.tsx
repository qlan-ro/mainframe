import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { RunSummary } from '@/lib/api/todos-github';

const RUN_FIXTURE: RunSummary = {
  runId: 'run-1',
  finishedAt: '2026-07-31T14:22:00.000Z',
  pairsReconciled: 5,
  overwrites: 4,
  failure: null,
  reached: 5,
  total: 5,
};

const PARTIAL_FAILURE_RUN: RunSummary = {
  runId: 'run-2',
  finishedAt: '2026-07-31T14:22:00.000Z',
  pairsReconciled: 3,
  overwrites: 0,
  failure: {
    kind: 'rate-limit',
    message: 'Rate limited by GitHub after 3 of 7 pairs. The 4 pairs not reached were left untouched.',
    reached: 3,
    total: 7,
  },
  reached: 3,
  total: 7,
};

const openDialog = vi.fn();
const dismissBanner = vi.fn();

let storeState: { lastRun: RunSummary | null; bannerDismissed: boolean };

vi.mock('../use-github-sync-store', () => ({
  useGitHubSyncStore: () => ({ ...storeState, openDialog, dismissBanner }),
}));

const { SyncRunBanner } = await import('../SyncRunBanner');

beforeEach(() => {
  vi.clearAllMocks();
  storeState = { lastRun: null, bannerDismissed: false };
});

describe('SyncRunBanner', () => {
  it.each([
    ['there is no lastRun', null, false],
    ['it was dismissed', RUN_FIXTURE, true],
    ['the run overwrote nothing', { ...RUN_FIXTURE, overwrites: 0 }, false],
  ])('renders nothing when %s', (_name, lastRun, bannerDismissed) => {
    storeState = { lastRun, bannerDismissed };
    const { container } = render(<SyncRunBanner />);
    expect(container.textContent).toBe('');
  });

  it('shows the counts, opens the report and dismisses', async () => {
    storeState.lastRun = RUN_FIXTURE;
    render(<SyncRunBanner />);
    const banner = screen.getByTestId('tasks-github-banner');
    expect(banner.textContent).toContain('5 pairs synced');
    expect(banner.textContent).toContain('4 fields overwritten');
    const report = screen.getByTestId('tasks-github-banner-report');
    expect(report.textContent).toContain('View report');

    await userEvent.click(report);
    expect(openDialog).toHaveBeenCalledWith({ kind: 'report' });
    await userEvent.click(screen.getByTestId('tasks-github-banner-dismiss'));
    expect(dismissBanner).toHaveBeenCalledOnce();
  });

  it('shows a partial failure reason, and no report link when nothing was overwritten', () => {
    storeState.lastRun = PARTIAL_FAILURE_RUN;
    render(<SyncRunBanner />);
    expect(screen.getByTestId('tasks-github-banner').textContent).toContain(
      'Rate limited by GitHub after 3 of 7 pairs. The 4 pairs not reached were left untouched.',
    );
    expect(screen.queryByTestId('tasks-github-banner-report')).toBeNull();
  });
});
