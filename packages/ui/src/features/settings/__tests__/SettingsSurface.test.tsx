import { useSettingsStore } from '@/store/settings';
import { SettingsSidebar } from '../SettingsSidebar';
import { expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { GENERAL_DEFAULTS } from '@qlan-ro/mainframe-types';
import { SettingsSurface } from '../SettingsSurface';

const getGeneralSettings = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/disk', () => ({
  readClaudeChats: async () => ({ keepDays: 30, bytes: null }),
  readWorktreeSpace: async () => ({ measuring: false, worktrees: [] }),
}));
vi.mock('@/lib/api/settings', () => ({ getGeneralSettings, getProviderSettings: () => Promise.resolve({}) }));
vi.mock('@/lib/api/update-channel', () => ({ getUpdateChannel: async () => 'stable' }));
vi.mock('@/store/adapters-seed', () => ({ refreshAdapters: () => {} }));

it('says when the saved settings could not be loaded, until a retry loads them', async () => {
  useSettingsStore.setState({ activeTab: 'history' });

  getGeneralSettings.mockRejectedValueOnce(new Error('offline'));
  await act(async () => render(<SettingsSurface port={31415} />));
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t load the worker’s settings.');

  expect(screen.queryByTestId('settings-worktree-dir-input')).toBeNull();
  getGeneralSettings.mockResolvedValueOnce({ ...GENERAL_DEFAULTS, worktreeDir: 'saved-dir' });
  await act(async () => fireEvent.click(screen.getByTestId('settings-load-retry')));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByTestId('settings-worktree-dir-input')).toHaveValue('saved-dir');
});

it.each(['finished work', 'show steps', 'Show the agent’s steps'])(
  'finds steps by %s and opens Chat',
  async (value) => {
    getGeneralSettings.mockResolvedValue(GENERAL_DEFAULTS);
    await act(async () =>
      render(
        <>
          <SettingsSidebar />
          <SettingsSurface port={31534} />
        </>,
      ),
    );
    fireEvent.change(screen.getByRole('searchbox'), { target: { value } });
    expect(screen.getByRole('combobox', { name: /agent.s steps/ })).toBeVisible();
    expect(screen.queryByText('Open links in')).toBeNull();
    fireEvent.click(screen.getByTestId('settings-result-chat'));
    expect(screen.getByText('Open links in')).toBeVisible();
  },
);

it('waits for saved values before showing controls', async () => {
  useSettingsStore.setState({ activeTab: 'history', search: '' });
  getGeneralSettings.mockReturnValueOnce(new Promise(() => {}));
  render(<SettingsSurface port={31534} />);
  expect(screen.queryByTestId('settings-worktree-dir-input')).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent('Loading the worker’s settings');
});

it.each([
  ['Send now', 'Enter while running'],
  ['fold the steps', 'Show the agent’s steps'],
  ['session stopped', 'Session error'],
  ['idle sessions', 'Free memory of idle sessions'],
])('filters controls by %s', async (search, label) => {
  getGeneralSettings.mockResolvedValue(GENERAL_DEFAULTS);
  useSettingsStore.setState({ search });
  await act(async () => render(<SettingsSurface port={31534} />));
  expect(screen.getByText(label)).toBeVisible();
  expect(screen.queryByText('Session finished')).toBeNull();
  expect(screen.queryByText('Open links in')).toBeNull();
  expect(screen.queryByTestId('settings-worktree-dir-input')).toBeNull();
});

it('keeps this app’s settings and its search working while the worker is offline', async () => {
  getGeneralSettings.mockRejectedValue(new Error('offline'));
  useSettingsStore.setState({ activeTab: 'general', search: '' });
  await act(async () => render(<SettingsSurface port={31534} />));
  expect(screen.getByRole('combobox', { name: 'UI size' })).toBeEnabled();
  expect(screen.queryByRole('alert')).toBeNull();

  act(() => useSettingsStore.setState({ search: 'size' }));
  expect(screen.getByRole('combobox', { name: 'UI size' })).toBeEnabled();
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t load the worker’s settings.');
  expect(screen.getByTestId('settings-load-retry')).toBeVisible();
});
