// Drives the real GitHubTokenField and useSaveGitHubToken on the automations store with a fake gateway.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const toastError = vi.fn();
const toastSuccess = vi.fn();
vi.mock('@/lib/toast', () => ({
  mfToast: {
    error: (...args: unknown[]) => toastError(...args),
    success: (...args: unknown[]) => toastSuccess(...args),
  },
}));

const openDialog = vi.fn();
const closeDialog = vi.fn();
let dialog: null | { kind: 'import' } | { kind: 'token'; returnTo?: 'import' };

vi.mock('../use-github-sync-store', () => ({
  useGitHubSyncStore: () => ({ dialog, openDialog, closeDialog }),
}));

import { useAutomationsStore } from '@/features/automations/data/use-automations-store';
import { createFakeGateway as fakeGateway } from '@/features/automations/data/__tests__/fake-gateway';

const { UpdateTokenDialog } = await import('../UpdateTokenDialog');

const input = () => screen.getByTestId('tasks-github-token-input');
const saveButton = () => screen.getByTestId('tasks-github-token-save');
const credentials = () => useAutomationsStore.getState().credentials;

function withPut(putCredential: () => Promise<void>) {
  useAutomationsStore.setState({ gateway: fakeGateway({ putCredential }) });
  return putCredential;
}

beforeEach(() => {
  vi.clearAllMocks();
  dialog = { kind: 'token' };
  useAutomationsStore.setState({ credentials: [], gateway: fakeGateway() });
});

describe('UpdateTokenDialog', () => {
  it('renders nothing when the open dialog is not the token dialog', () => {
    dialog = { kind: 'import' };
    render(<UpdateTokenDialog />);
    expect(screen.queryByTestId('tasks-github-token-dialog')).toBeNull();
  });

  it('masks the token, guards empty input, and saves the trimmed token under github, then closes', async () => {
    const putCredential = withPut(vi.fn(async () => {}));
    render(<UpdateTokenDialog />);
    expect(input().getAttribute('type')).toBe('password');
    expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
    await userEvent.type(input(), '{Enter}');
    await userEvent.type(input(), '   ');
    expect(saveButton()).toHaveAccessibleDescription('Paste a token first');
    expect(putCredential).not.toHaveBeenCalled();

    await userEvent.type(input(), 'ghp_live_abc  ');
    await userEvent.click(saveButton());

    expect(putCredential).toHaveBeenCalledExactlyOnceWith('github', 'ghp_live_abc');
    expect(credentials()).toEqual(['github']);
    expect(toastSuccess).toHaveBeenCalledWith('GitHub token updated');
    expect(toastError).not.toHaveBeenCalled();
    expect(closeDialog).toHaveBeenCalledOnce();
    expect(openDialog).not.toHaveBeenCalled();
  });

  it('saves on Enter and reopens the import dialog when reached from the import failure', async () => {
    dialog = { kind: 'token', returnTo: 'import' };
    render(<UpdateTokenDialog />);
    await userEvent.type(input(), 'ghp_live_abc{Enter}');

    expect(openDialog).toHaveBeenCalledWith({ kind: 'import' });
    expect(closeDialog).not.toHaveBeenCalled();
  });

  it('disables Save while a save is in flight, so Enter cannot save twice', async () => {
    const putCredential = withPut(vi.fn(() => new Promise<void>(() => {})));
    render(<UpdateTokenDialog />);
    await userEvent.type(input(), 'ghp_live_abc');
    await userEvent.click(saveButton());

    expect(saveButton()).toHaveAttribute('aria-busy', 'true');
    await userEvent.type(input(), '{Enter}');
    expect(putCredential).toHaveBeenCalledOnce();
  });

  it('on a failed save toasts, registers nothing, stays open, and navigates nowhere', async () => {
    dialog = { kind: 'token', returnTo: 'import' };
    withPut(async () => {
      throw new Error('keyring locked');
    });
    render(<UpdateTokenDialog />);
    await userEvent.type(input(), 'ghp_live_abc');
    await userEvent.click(saveButton());

    expect(toastError).toHaveBeenCalledWith('Could not save the GitHub token', { description: 'keyring locked' });
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(credentials()).toEqual([]);
    expect(openDialog).not.toHaveBeenCalled();
    expect(closeDialog).not.toHaveBeenCalled();
    expect(screen.getByTestId('tasks-github-token-dialog')).toBeTruthy();
  });
});
