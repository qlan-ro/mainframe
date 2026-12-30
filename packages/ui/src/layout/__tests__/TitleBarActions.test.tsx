/** The title bar's More menu, theme and updates button: the app's update alone, or a menu once a provider CLI has one (#405). */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ProviderCliStatus } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { AutomationInteractionSummary } from '@/features/automations/contract';
import { useAutomationsStore } from '@/features/automations/data/use-automations-store';
import { useAppUpdate } from '@/store/app-update';
import { applyProviderCliStatus, resetProviderCliStatuses } from '@/store/cli-update';
import { useSettingsStore } from '@/store/settings';
import { useTheme } from '@/store/theme';
import { useUiPrefs } from '@/store/ui-prefs';

const { host, updateProviderCli } = vi.hoisted(() => {
  const updates = { download: vi.fn(), install: vi.fn() };
  return { host: { updates, app: { getInfo: async () => ({ version: '1.0.0' }) } }, updateProviderCli: vi.fn() };
});
vi.mock('@/lib/host', () => ({ useHost: () => host, getHost: () => host }));
vi.mock('@/lib/api/cli-update', () => ({ updateProviderCli }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));

import { TitleBarActions } from '../TitleBarActions';

const cli = (adapterId: string, overrides: Partial<ProviderCliStatus> = {}): ProviderCliStatus => ({
  adapterId,
  installedVersion: '0.155.1',
  latestVersion: '0.163.0',
  updateAvailable: true,
  installMethod: 'homebrew',
  updateCommand: 'brew upgrade --cask codex',
  canUpdate: true,
  checkFailed: false,
  ...overrides,
});
const run = { output: 'EACCES', startedAt: 1, permissionDenied: true };
const renderBar = () => render(<TitleBarActions />, { wrapper: TooltipProvider });
const bar = (id: string) => screen.getByTestId(`title-bar-${id}`);
// Radix menu triggers open on pointerdown, not click.
const openMenu = (id = 'update') => fireEvent.pointerDown(bar(id), { button: 0 });
const appUpdate = () => act(() => useAppUpdate.setState({ status: { state: 'available', version: '2.11.0' } }));

beforeEach(() => {
  vi.clearAllMocks();
  resetProviderCliStatuses();
  useAppUpdate.setState({ status: { state: 'not-available' } });
  useAutomationsStore.setState({ interactions: [] });
  useSettingsStore.setState({ activeTab: 'general', selectedProvider: null });
  useUiPrefs.setState({ sidebarView: 'tasks', sidebarVisible: false });
});

it.each([
  ['automations', 'Automations'],
  ['advisor', 'Setup Advisor'],
])('opens %s from More', (view, name) => {
  renderBar();
  openMenu('more');
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
    expect.stringMatching(/^Automations/),
    expect.stringMatching(/^Setup Advisor/),
    expect.stringMatching(/^Keyboard shortcuts/),
  ]);
  fireEvent.click(screen.getByRole('menuitem', { name: new RegExp('^' + name) }));
  expect(useUiPrefs.getState().sidebarView).toBe(view);
});

it('says how many automations wait for input', () => {
  useAutomationsStore.setState({ interactions: [{ id: 'i-1' } as AutomationInteractionSummary] });
  renderBar();
  openMenu('more');
  expect(bar('more-automations')).toHaveTextContent('1 waiting');
});

it('switches the theme and back', () => {
  renderBar();
  fireEvent.click(screen.getByRole('button', { name: 'Switch to dark' }));
  expect(useTheme.getState().resolvedMode).toBe('dark');
  fireEvent.click(screen.getByRole('button', { name: 'Switch to light' }));
  expect(useTheme.getState().resolvedMode).toBe('light');
});

it('has no updates button until there is an update, and downloads a lone app update automatically', () => {
  applyProviderCliStatus(cli('codex', { updateAvailable: false }));
  renderBar();
  expect(screen.queryByTestId('title-bar-update')).toBeNull();
  appUpdate();
  openMenu();
  expect(bar('update-app')).toHaveTextContent('Downloading');
  expect(host.updates.download).toHaveBeenCalledTimes(1);
});

it('lists the app and every CLI update, and runs either from its row', async () => {
  updateProviderCli.mockResolvedValue(cli('codex', { update: { state: 'running', ...run } }));
  applyProviderCliStatus(cli('codex'));
  renderBar();
  expect(bar('update')).toHaveAccessibleName('An update is available for codex');
  expect(screen.queryByTestId('title-bar-update-dot')).toBeNull();
  appUpdate();
  expect(bar('update')).toHaveAccessibleName(/Downloading Mainframe/);
  openMenu();
  expect(bar('update-app')).toHaveTextContent('Downloading');
  expect(bar('update-cli-codex')).toHaveTextContent('0.155.1 → 0.163.0');
  expect(updateProviderCli).not.toHaveBeenCalled();
  fireEvent.click(bar('update-cli-codex'));
  expect(updateProviderCli).toHaveBeenCalledWith('codex', 31415);
  await waitFor(() => expect(bar('update-cli-codex')).toHaveAttribute('data-disabled'));
  expect(host.updates.download).toHaveBeenCalledTimes(1);
});

it.each<[string, Partial<ProviderCliStatus>, string]>([
  ['a manual-only install', { canUpdate: false, installMethod: 'unknown' }, 'update manually'],
  ['a failed run', { update: { state: 'failed', finishedAt: 2, ...run } }, 'Failed: needs an administrator'],
])('%s opens Settings → Providers instead of running anything', (_name, status, detail) => {
  applyProviderCliStatus(cli('claude', status));
  renderBar();
  openMenu();
  expect(bar('update-cli-claude')).toHaveTextContent(detail);
  fireEvent.click(bar('update-cli-claude'));
  expect(updateProviderCli).not.toHaveBeenCalled();
  expect(useSettingsStore.getState()).toMatchObject({ activeTab: 'providers', selectedProvider: 'claude' });
  expect(useUiPrefs.getState()).toMatchObject({ sidebarView: 'settings', sidebarVisible: true });
});
