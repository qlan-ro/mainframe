/** The rail's views, and its updates button: the app's update alone, or a menu once a provider CLI has one (#405). */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ProviderCliStatus, UpdateStatus } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { AutomationInteractionSummary } from '@/features/automations/contract';
import { useAutomationsStore } from '@/features/automations/data/use-automations-store';
import { applyProviderCliStatus, resetProviderCliStatuses } from '@/store/cli-update';
import { useSettingsStore } from '@/store/settings';
import { useUiPrefs } from '@/store/ui-prefs';

const { host, updateProviderCli } = vi.hoisted(() => {
  const updates = {
    push: (_status: UpdateStatus) => {},
    onStatus: (push: (status: UpdateStatus) => void) => {
      updates.push = push;
      return Promise.resolve(() => undefined);
    },
    download: vi.fn(),
    install: vi.fn(),
  };
  return { host: { updates }, updateProviderCli: vi.fn() };
});
vi.mock('@/lib/host', () => ({ useHost: () => host }));
vi.mock('@/lib/api/cli-update', () => ({ updateProviderCli }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
vi.mock('@/features/daemon/DaemonSwitcher', () => ({ DaemonSwitcher: () => null }));
vi.mock('@assistant-ui/react', () => ({ useAuiState: () => undefined }));
vi.mock('@/lib/api/project-bots', () => ({ projectBots: { list: () => new Promise(() => {}) } }));

import { NavRail } from '../NavRail';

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
const renderRail = () => render(<NavRail />, { wrapper: TooltipProvider });
const rail = (id: string) => screen.getByTestId(`shell-rail-${id}`);
// Radix menu triggers open on pointerdown, not click.
const openMenu = () => fireEvent.pointerDown(rail('update'), { button: 0 });
const appUpdate = () => act(() => host.updates.push({ state: 'available', version: '2.11.0' }));

beforeEach(() => {
  vi.clearAllMocks();
  resetProviderCliStatuses();
  useAutomationsStore.setState({ interactions: [] });
  useSettingsStore.setState({ activeTab: 'general', selectedProvider: null });
  useUiPrefs.setState({ sidebarView: 'tasks', sidebarVisible: false });
});

it('marks the view on show, opens the sidebar on a picked one, and dots Automations while one waits for input', () => {
  renderRail();
  expect(rail('tasks')).toHaveAttribute('aria-pressed', 'true');
  expect(rail('automations')).not.toHaveAttribute('aria-pressed');
  fireEvent.click(rail('automations'));
  expect(useUiPrefs.getState()).toMatchObject({ sidebarView: 'automations', sidebarVisible: true });

  expect(screen.queryByTestId('shell-rail-automations-pending')).toBeNull();
  act(() => useAutomationsStore.setState({ interactions: [{ id: 'i-1' } as AutomationInteractionSummary] }));
  expect(rail('automations-pending')).toBeInTheDocument();
});

it('has no updates button until there is an update, and downloads a lone app update on click', () => {
  applyProviderCliStatus(cli('codex', { updateAvailable: false }));
  renderRail();
  expect(screen.queryByTestId('shell-rail-update')).toBeNull();
  appUpdate();
  fireEvent.click(rail('update'));
  expect(host.updates.download).toHaveBeenCalledTimes(1);
});

it('lists the app and every CLI update, and runs either from its row', async () => {
  updateProviderCli.mockResolvedValue(cli('codex', { update: { state: 'running', ...run } }));
  applyProviderCliStatus(cli('codex'));
  renderRail();
  expect(rail('update')).toHaveAccessibleName('An update is available for codex');
  expect(rail('update-dot')).toBeInTheDocument();
  appUpdate();
  expect(rail('update')).toHaveAccessibleName('2 updates available');

  openMenu();
  expect(rail('update-app')).toHaveTextContent('Version 2.11.0 is available');
  expect(rail('update-cli-codex')).toHaveTextContent('0.155.1 → 0.163.0');
  fireEvent.click(rail('update-cli-codex'));
  expect(updateProviderCli).toHaveBeenCalledWith('codex', 31415);
  await waitFor(() => expect(rail('update')).toHaveAccessibleName('Updating codex…'));
  expect(host.updates.download).not.toHaveBeenCalled();

  openMenu();
  expect(rail('update-cli-codex')).toHaveAttribute('data-disabled');
  fireEvent.click(rail('update-app'));
  expect(host.updates.download).toHaveBeenCalledTimes(1);
});

it.each<[string, Partial<ProviderCliStatus>, string]>([
  ['a manual-only install', { canUpdate: false, installMethod: 'unknown' }, 'update manually'],
  ['a failed run', { update: { state: 'failed', finishedAt: 2, ...run } }, 'Update failed'],
])('%s opens Settings → Providers instead of running anything', (_name, status, detail) => {
  applyProviderCliStatus(cli('claude', status));
  renderRail();
  openMenu();
  expect(rail('update-cli-claude')).toHaveTextContent(detail);
  fireEvent.click(rail('update-cli-claude'));
  expect(updateProviderCli).not.toHaveBeenCalled();
  expect(useSettingsStore.getState()).toMatchObject({ activeTab: 'providers', selectedProvider: 'claude' });
  expect(useUiPrefs.getState()).toMatchObject({ sidebarView: 'settings', sidebarVisible: true });
});
