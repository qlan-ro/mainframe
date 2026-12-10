import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Report, ReportRow } from '@/lib/api/todos-github';

const ROW_A: ReportRow = {
  id: 'row-1',
  todoNumber: 285,
  todoTitle: 'Fix the login bug that has been reported by several long-standing customers',
  issueNumber: 219,
  field: 'title',
  winner: 'github',
  rule: 'recency',
  localAt: '2026-07-31T13:58:02.000Z',
  remoteAt: '2026-07-31T14:04:11.000Z',
  remoteCoarse: false,
  winningValue: 'Fix login regression on Safari',
  replacedValue: 'Fix the login bug',
};

const ROW_B: ReportRow = {
  id: 'row-2',
  todoNumber: 286,
  todoTitle: 'Sync GitHub issues',
  issueNumber: 220,
  field: 'state',
  winner: 'github',
  rule: 'in-progress-close',
  localAt: null,
  remoteAt: null,
  remoteCoarse: false,
  winningValue: 'done',
  replacedValue: 'in_progress',
};

const REPORT: Report = {
  runId: 'run-1',
  finishedAt: '2026-07-31T14:22:00.000Z',
  pairsReconciled: 5,
  failure: null,
  rows: [ROW_A, ROW_B],
};
const FAILURE = 'Rate limited by GitHub after 3 of 7 pairs. The 4 pairs not reached were left untouched.';

let dialog: null | { kind: 'report' } | { kind: 'link' };
let report: Report | null;

vi.mock('../use-github-sync-store', () => ({
  useGitHubSyncStore: () => ({ dialog, report }),
}));

const { SyncReportDialog } = await import('../SyncReportDialog');
const dialogText = () => screen.getByTestId('tasks-github-report-dialog').textContent;

beforeEach(() => {
  dialog = { kind: 'report' };
  report = REPORT;
});

describe('SyncReportDialog', () => {
  it('renders nothing for another dialog, and the empty state for a report with no rows', () => {
    dialog = { kind: 'link' };
    const { container, unmount } = render(<SyncReportDialog />);
    expect(container.textContent).toBe('');
    unmount();

    dialog = { kind: 'report' };
    report = { ...REPORT, rows: [] };
    render(<SyncReportDialog />);
    expect(dialogText()).toContain('Nothing was overwritten in this run.');
    expect(screen.queryByTestId('tasks-github-report-row-row-1')).toBeNull();
  });

  it('states the counts and collapsed rows, with no failure sentence and no raw status key', () => {
    render(<SyncReportDialog />);
    expect(dialogText()).toContain('5 pairs reconciled at');
    expect(dialogText()).toContain('2 fields were overwritten — the replaced values are below.');
    expect(dialogText()).not.toContain('Rate limited');
    const rowA = screen.getByTestId('tasks-github-report-row-row-1').textContent;
    for (const part of ['219', 'Title', 'GitHub won']) expect(rowA, part).toContain(part);
    expect(screen.getByTestId('tasks-github-report-row-row-2').textContent).not.toContain('in_progress');
  });

  it('shows the failure sentence when the run failed part way', () => {
    report = { ...REPORT, failure: { kind: 'rate-limit', message: FAILURE, reached: 3, total: 7 } };
    render(<SyncReportDialog />);
    expect(dialogText()).toContain(FAILURE);
  });

  it('expands rows independently to show the rule, Now line, replaced value and copy button', async () => {
    render(<SyncReportDialog />);
    await userEvent.click(screen.getByTestId('tasks-github-report-row-row-1'));
    const rowA = screen.getByTestId('tasks-github-report-row-row-1').textContent;
    for (const part of ['more recent change won', 'Fix login regression on Safari', 'Fix the login bug'])
      expect(rowA, part).toContain(part);
    expect(screen.getByTestId('tasks-github-report-copy-row-1')).toBeTruthy();
    expect(screen.queryByTestId('tasks-github-report-copy-row-2')).toBeNull();

    await userEvent.click(screen.getByTestId('tasks-github-report-row-row-2'));
    expect(screen.getByTestId('tasks-github-report-copy-row-1')).toBeTruthy();
    expect(screen.getByTestId('tasks-github-report-copy-row-2')).toBeTruthy();
    expect(screen.getByTestId('tasks-github-report-row-row-2').textContent).toContain(
      'remote close applied to an in-progress todo',
    );
  });
});
