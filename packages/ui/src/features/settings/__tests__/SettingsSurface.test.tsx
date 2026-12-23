import { expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { GENERAL_DEFAULTS } from '@qlan-ro/mainframe-types';
import { SettingsSurface } from '../SettingsSurface';

const getGeneralSettings = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/settings', () => ({ getGeneralSettings, getProviderSettings: () => Promise.resolve({}) }));
vi.mock('@/store/adapters-seed', () => ({ refreshAdapters: () => {} }));

it('says when the saved settings could not be loaded, until a retry loads them', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  getGeneralSettings.mockRejectedValueOnce(new Error('offline'));
  await act(async () => render(<SettingsSurface port={31415} />));
  expect(screen.getByRole('alert')).toHaveTextContent('Could not load settings.');

  getGeneralSettings.mockResolvedValueOnce({ ...GENERAL_DEFAULTS, worktreeDir: 'saved-dir' });
  await act(async () => fireEvent.click(screen.getByTestId('settings-load-retry')));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByTestId('settings-worktree-dir-input')).toHaveValue('saved-dir');
});
