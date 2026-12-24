import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { RemoteIssue } from '@/lib/api/todos-github';

const ISSUES: RemoteIssue[] = [
  { number: 101, title: 'Crash on startup', labels: ['bug'], pairedTodoNumber: null },
  { number: 102, title: 'Improve onboarding copy', labels: [], pairedTodoNumber: null },
  { number: 103, title: 'Flaky upload test', labels: ['bug', 'flaky'], pairedTodoNumber: 219 },
];

const toastError = vi.fn();
vi.mock('@/lib/toast', () => ({ mfToast: { error: (...args: unknown[]) => toastError(...args) } }));

const importIssues = vi.fn();
const closeDialog = vi.fn();
const openDialog = vi.fn();

let dialog: null | { kind: 'import' } | { kind: 'link' };
let issues: RemoteIssue[];
let error: string | null;
let errorAuth: boolean;

vi.mock('../use-github-sync-store', () => ({
  useGitHubSyncStore: () => ({ dialog, issues, error, errorAuth, importIssues, openDialog, closeDialog }),
}));

const { ImportIssuesDialog } = await import('../ImportIssuesDialog');

beforeEach(() => {
  vi.clearAllMocks();
  importIssues.mockResolvedValue({ imported: [], skipped: [] });
  dialog = { kind: 'import' };
  issues = ISSUES;
  error = null;
  errorAuth = false;
});

const AUTH_ERROR = 'GitHub rejected the stored credential — the token is missing, expired, or revoked.';
const EMPTY = 'No open issues to import.';

describe('ImportIssuesDialog', () => {
  it('renders nothing when the dialog is not an import dialog', () => {
    dialog = { kind: 'link' };
    const { container } = render(<ImportIssuesDialog />);
    expect(container.textContent).toBe('');
  });

  it('lists each issue, disables a paired one, and imports only what was picked', async () => {
    render(<ImportIssuesDialog />);
    expect(screen.getByTestId('tasks-github-import-issue-101').textContent).toContain('Crash on startup');
    expect(screen.getByTestId('tasks-github-import-issue-102').textContent).toContain('Improve onboarding copy');
    const pairedRow = screen.getByTestId('tasks-github-import-issue-103');
    expect(pairedRow.textContent).toContain('Flaky upload test');
    expect(pairedRow.textContent).toContain('Already paired with task #219');
    expect(pairedRow.querySelector('input,button')).toBeDisabled();

    await userEvent.click(screen.getByTestId('tasks-github-import-issue-101'));
    await userEvent.click(screen.getByTestId('tasks-github-import-confirm'));
    expect(importIssues).toHaveBeenCalledWith([101]);
  });

  it('select-all toggles every importable row, never a paired one', async () => {
    render(<ImportIssuesDialog />);
    const selectAll = screen.getByTestId('tasks-github-import-all');
    await userEvent.click(selectAll);
    expect(screen.getByText('Import 2 issues')).toBeTruthy();
    await userEvent.click(selectAll);
    expect(screen.getByText('Import 0 issues')).toBeTruthy();

    await userEvent.click(selectAll);
    await userEvent.click(screen.getByTestId('tasks-github-import-confirm'));
    expect(importIssues).toHaveBeenCalledWith([101, 102]);
    expect(closeDialog).toHaveBeenCalledOnce();
    expect(toastError).not.toHaveBeenCalled();
  });

  it('says how many issues were imported and why each of the others was not', async () => {
    importIssues.mockResolvedValue({
      imported: [{ issueNumber: 101, todoId: 'todo-a', todoNumber: 220 }],
      skipped: [
        { issueNumber: 102, reason: 'rate limited, retry after 60s' },
        { issueNumber: 104, reason: 'not found' },
      ],
    });
    issues = [...ISSUES, { number: 104, title: 'Broken link', labels: [], pairedTodoNumber: null }];
    render(<ImportIssuesDialog />);
    await userEvent.click(screen.getByTestId('tasks-github-import-all'));
    await userEvent.click(screen.getByTestId('tasks-github-import-confirm'));

    expect(toastError).toHaveBeenCalledExactlyOnceWith('Imported 1 of 3 issues', {
      description: '#102: rate limited, retry after 60s\n#104: not found',
    });
    expect(closeDialog).toHaveBeenCalledOnce();
  });

  it.each([
    ['no issues and no error', null, false],
    ['a non-credential failure', 'daemon unreachable', false],
    ['a rejected credential', AUTH_ERROR, true],
  ])('with %s shows the error or empty state, and the token fix only for auth', (_name, loadError, auth) => {
    issues = [];
    error = loadError;
    errorAuth = auth;
    render(<ImportIssuesDialog />);
    expect(screen.queryByTestId('tasks-github-import-error')?.textContent ?? null).toBe(loadError);
    expect(screen.queryByText(EMPTY) !== null).toBe(loadError === null);
    expect(screen.queryByTestId('tasks-github-import-update-token') !== null).toBe(auth);
  });

  it('the token fix opens the token dialog set to return to import', async () => {
    issues = [];
    error = AUTH_ERROR;
    errorAuth = true;
    render(<ImportIssuesDialog />);
    const fix = screen.getByTestId('tasks-github-import-update-token');
    expect(fix.textContent).toContain('Update GitHub token…');
    await userEvent.click(fix);
    expect(openDialog).toHaveBeenCalledWith({ kind: 'token', returnTo: 'import' });
  });
});
