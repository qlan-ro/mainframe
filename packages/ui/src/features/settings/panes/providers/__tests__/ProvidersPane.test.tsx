import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { useSettingsStore } from '@/store/settings';
import { resetAdapters, seedAdapters } from '@/store/adapters';
import { ProvidersPane } from '../ProvidersPane';

const updateGeneralSettings = vi.hoisted(() => vi.fn((): Promise<void> => Promise.resolve()));
vi.mock('@/lib/api/settings', () => ({ updateGeneralSettings, getConfigConflicts: () => Promise.resolve([]) }));

const adapter = (id: string, name: string, installed: boolean) =>
  ({ id, name, installed, capabilities: {}, models: [] }) as unknown as AdapterInfo;

beforeEach(() => {
  resetAdapters();
  seedAdapters([adapter('claude', 'Claude', true), adapter('gemini', 'Gemini', false)]);
  useSettingsStore.setState({ providers: {}, selectedProvider: 'claude' });
});

it.each([
  ['claude', 'CClaudeDetected on PATH'],
  ['gemini', 'GGeminiNot installed'],
])('heads the %s pane with "%s"', async (id, text) => {
  useSettingsStore.setState({ selectedProvider: id });
  await act(async () => render(<ProvidersPane port={31415} />));
  expect(screen.getByTestId(`settings-provider-header-${id}`).textContent).toBe(text);
});

it('picks the default provider among the installed ones, or clears it with Auto', async () => {
  await act(async () => render(<ProvidersPane port={31415} />));
  const select = screen.getByTestId('settings-default-provider-select');
  const choose = (name: string) => act(async () => fireEvent.click(screen.getByRole('option', { name })));
  expect(select).toHaveTextContent('Auto (first installed)');

  fireEvent.click(select);
  expect(screen.getAllByRole('option').map((item) => item.textContent)).toEqual(['Auto (first installed)', 'Claude']);
  await choose('Claude');
  expect(updateGeneralSettings).toHaveBeenLastCalledWith(31415, { defaultAdapterId: 'claude' });
  expect(useSettingsStore.getState().general.defaultAdapterId).toBe('claude');
  expect(select).toHaveTextContent('Claude');

  fireEvent.click(select);
  await choose('Auto (first installed)');
  expect(updateGeneralSettings).toHaveBeenLastCalledWith(31415, { defaultAdapterId: null });
  expect(useSettingsStore.getState().general.defaultAdapterId).toBeNull();
});

it('keeps the old default provider and says why when saving a new one fails', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  updateGeneralSettings.mockRejectedValueOnce(new Error('disk full'));
  useSettingsStore.getState().patchGeneral({ defaultAdapterId: null });
  await act(async () => render(<ProvidersPane port={31415} />));
  const select = screen.getByTestId('settings-default-provider-select');
  fireEvent.click(select);
  await act(async () => fireEvent.click(screen.getByRole('option', { name: 'Claude' })));
  expect(select).toHaveTextContent('Auto (first installed)');
  expect(screen.getByRole('alert')).toHaveTextContent('disk full');
});
