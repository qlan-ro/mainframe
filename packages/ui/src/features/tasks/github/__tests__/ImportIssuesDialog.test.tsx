import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { RemoteIssue } from '@/lib/api/todos-github';

const ISSUES: RemoteIssue[] = [
  { number: 101, title: 'Crash on startup', labels: ['bug'], pairedTodoNumber: null },
  { number: 102, title: 'Improve onboarding copy', labels: [], pairedTodoNumber: null },
  { number: 103, title: 'Flaky upload test', labels: ['bug', 'flaky'], pairedTodoNumber: 219 },
];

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
