import { useSettingsStore } from '@/store/settings';
import { SettingsSidebar } from '../SettingsSidebar';
import { expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { GENERAL_DEFAULTS } from '@qlan-ro/mainframe-types';
import { SettingsSurface } from '../SettingsSurface';

const getGeneralSettings = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/settings', () => ({ getGeneralSettings, getProviderSettings: () => Promise.resolve({}) }));
vi.mock('@/store/adapters-seed', () => ({ refreshAdapters: () => {} }));

it('says when the saved settings could not be loaded, until a retry loads them', async () => {
  useSettingsStore.setState({ activeTab: 'history' });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  getGeneralSettings.mockRejectedValueOnce(new Error('offline'));
  await act(async () => render(<SettingsSurface port={31415} />));
  expect(screen.getByRole('alert')).toHaveTextContent('Could not load settings.');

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
