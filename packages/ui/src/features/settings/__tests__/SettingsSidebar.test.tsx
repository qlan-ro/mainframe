import { expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useSettingsStore } from '@/store/settings';
import { SettingsSidebar } from '../SettingsSidebar';

it('opens one Providers page and clears the search', () => {
  render(<SettingsSidebar />);
  const search = screen.getByRole('searchbox');
  fireEvent.change(search, { target: { value: 'model' } });
  fireEvent.click(screen.getByRole('button', { name: 'Providers' }));
  expect(search).toHaveValue('');
  expect(useSettingsStore.getState().activeTab).toBe('providers');
});
