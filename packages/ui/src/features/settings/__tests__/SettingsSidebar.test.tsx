import { beforeEach, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { useSettingsStore } from '@/store/settings';
import { resetAdapters, seedAdapters } from '@/store/adapters';
import { SettingsSidebar } from '../SettingsSidebar';

const gemini = { id: 'gemini', name: 'Gemini', installed: false } as AdapterInfo;
const claude = { id: 'claude', name: 'Claude', installed: true } as AdapterInfo;

beforeEach(() => {
  useSettingsStore.setState({ activeTab: 'general', selectedProvider: null });
  resetAdapters();
});

it.each([
  ['the first installed provider', null, [gemini, claude], 'claude'],
  ['the first provider when none is installed', null, [gemini], 'gemini'],
  ['the provider already selected', 'gemini', [gemini, claude], 'gemini'],
])('opens Providers on %s, never on a blank pane', (_name, selectedProvider, adapters, expected) => {
  useSettingsStore.setState({ selectedProvider });
  seedAdapters(adapters);
  render(<SettingsSidebar />);
  fireEvent.click(screen.getByTestId('settings-nav-providers'));
  expect(useSettingsStore.getState()).toMatchObject({ activeTab: 'providers', selectedProvider: expected });
});

it('lists the account and Chat after General and opens it without selecting a provider', () => {
  seedAdapters([claude]);
  render(<SettingsSidebar />);
  const names = screen.getAllByTestId(/^settings-nav-/).map((item) => item.textContent);
  expect(names.slice(0, 5)).toEqual(['General', 'Account and workers', 'Chat', 'Voice', 'Providers']);
  fireEvent.click(screen.getByTestId('settings-nav-chat'));
  expect(useSettingsStore.getState()).toMatchObject({ activeTab: 'chat', selectedProvider: null });
});
