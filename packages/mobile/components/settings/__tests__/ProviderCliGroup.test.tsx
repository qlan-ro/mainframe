import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent, waitFor, act } from '@testing-library/react';
import React from 'react';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('expo-haptics', () => ({
  notificationAsync: vi.fn().mockResolvedValue(undefined),
  NotificationFeedbackType: { Success: 'success' },
}));
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn().mockResolvedValue(undefined) }));
vi.mock('react-native-reanimated', () => ({
  default: {
    View: ({ testID, children }: { testID?: string; children?: React.ReactNode }) =>
      React.createElement('div', { 'data-testid': testID }, children),
  },
  useSharedValue: (v: number) => ({ value: v }),
  useAnimatedStyle: (fn: () => unknown) => fn(),
  withTiming: (v: number) => v,
  withRepeat: (v: number) => v,
  Easing: { linear: (v: number) => v },
}));
const checkProviderCli = vi.fn();
const updateProviderCli = vi.fn();
vi.mock('../../../lib/api', () => ({
  checkProviderCli: (...a: unknown[]) => checkProviderCli(...a),
  updateProviderCli: (...a: unknown[]) => updateProviderCli(...a),
}));

import { ProviderCliGroup } from '../ProviderCliGroup';
import { applyProviderCliStatus, resetProviderCliStatuses } from '../../../store/cli-update';
import type { ProviderCliStatus } from '@qlan-ro/mainframe-types';

const status = (overrides: Partial<ProviderCliStatus> = {}): ProviderCliStatus => ({
  adapterId: 'claude',
  installedVersion: '2.1.0',
  latestVersion: '2.2.0',
  updateAvailable: true,
  installMethod: 'npm',
  updateCommand: 'npm i -g @anthropic-ai/claude-code',
  canUpdate: true,
  checkFailed: false,
  ...overrides,
});

beforeEach(() => {
  resetProviderCliStatuses();
  checkProviderCli.mockReset();
  updateProviderCli.mockReset();
});

describe('ProviderCliGroup', () => {
  it('renders nothing when the daemon reports no updatable CLI', () => {
    const { queryByTestId } = render(<ProviderCliGroup />);
    expect(queryByTestId('settings-provider-cli-group')).toBeNull();
  });

  it('shows installed and latest versions with an Update action', () => {
    applyProviderCliStatus(status());
    const { getByTestId } = render(<ProviderCliGroup />);
    expect(getByTestId('settings-claude-cli-version').textContent).toBe('Installed 2.1.0 · Latest 2.2.0');
    expect(getByTestId('settings-claude-cli-update').textContent).toBe('Update to 2.2.0');
  });

  it('offers no Update when already current', () => {
    applyProviderCliStatus(status({ updateAvailable: false, latestVersion: '2.1.0' }));
    const { getByTestId, queryByTestId } = render(<ProviderCliGroup />);
    expect(getByTestId('settings-claude-cli-version').textContent).toBe('Installed 2.1.0 · Up to date');
    expect(queryByTestId('settings-claude-cli-update')).toBeNull();
  });

  it('notes a failed latest-version check', () => {
    applyProviderCliStatus(status({ updateAvailable: false, latestVersion: undefined, checkFailed: true }));
    const { getByTestId } = render(<ProviderCliGroup />);
    expect(getByTestId('settings-claude-cli-version').textContent).toContain('Latest unknown');
    expect(getByTestId('settings-claude-cli-method').textContent).toBe('npm · Couldn’t check for updates');
  });

  it('applies the status returned by Check', async () => {
    applyProviderCliStatus(status({ updateAvailable: false, latestVersion: '2.1.0' }));
    checkProviderCli.mockResolvedValue(status({ latestVersion: '2.3.0' }));
    const { getByTestId } = render(<ProviderCliGroup />);
    fireEvent.click(getByTestId('settings-claude-cli-check'));
    await waitFor(() => expect(getByTestId('settings-claude-cli-version').textContent).toContain('Latest 2.3.0'));
    expect(checkProviderCli).toHaveBeenCalledWith('claude');
  });

  it('starts the update, shows progress, then the result as pushes arrive', async () => {
    applyProviderCliStatus(status());
    const running = status({
      update: { state: 'running', output: 'npm warn\ninstalling', startedAt: 10, permissionDenied: false },
    });
    updateProviderCli.mockResolvedValue(running);
    const { getByTestId } = render(<ProviderCliGroup />);
    fireEvent.click(getByTestId('settings-claude-cli-update'));
    await waitFor(() => expect(getByTestId('settings-claude-cli-output').textContent).toBe('npm warn\ninstalling'));
    expect(getByTestId('settings-claude-cli-update').textContent).toContain('Updating…');

    act(() =>
      applyProviderCliStatus(
        status({
          updateAvailable: false,
          installedVersion: '2.2.0',
          update: {
            state: 'succeeded',
            output: 'ok',
            startedAt: 10,
            finishedAt: 20,
            permissionDenied: false,
            versionAfter: '2.2.0',
          },
        }),
      ),
    );
    expect(getByTestId('settings-claude-cli-update-result').textContent).toContain('Updated to 2.2.0');
  });

  it('shows the start error when the update request fails', async () => {
    applyProviderCliStatus(status());
    updateProviderCli.mockRejectedValue(new Error('HTTP 409'));
    const { getByTestId } = render(<ProviderCliGroup />);
    fireEvent.click(getByTestId('settings-claude-cli-update'));
    await waitFor(() => expect(getByTestId('settings-claude-cli-error').textContent).toBe('HTTP 409'));
  });

  it('shows the manual command instead of Update for an unknown install', () => {
    applyProviderCliStatus(
      status({ canUpdate: false, installMethod: 'unknown', updateCommand: 'brew upgrade claude' }),
    );
    const { getByTestId, queryByTestId } = render(<ProviderCliGroup />);
    expect(queryByTestId('settings-claude-cli-update')).toBeNull();
    expect(getByTestId('settings-claude-cli-manual-command').textContent).toContain('brew upgrade claude');
  });

  it('explains a failed run and offers the manual command when permission was denied', () => {
    applyProviderCliStatus(
      status({
        update: { state: 'failed', output: 'EACCES', startedAt: 1, error: 'exit status 243', permissionDenied: true },
      }),
    );
    const { getByTestId } = render(<ProviderCliGroup />);
    expect(getByTestId('settings-claude-cli-update-result').textContent).toContain('exit status 243');
    expect(getByTestId('settings-claude-cli-manual-command').textContent).toContain('npm i -g');
  });
});
