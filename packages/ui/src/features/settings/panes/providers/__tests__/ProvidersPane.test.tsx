import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { getHost, setHostForTesting, resetHostForTesting } from '@/lib/host';
import { applyProviderCliStatus, resetProviderCliStatuses } from '@/store/cli-update';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { useSettingsStore } from '@/store/settings';
import { applyAdapterModels, resetAdapters, seedAdapters } from '@/store/adapters';
import { ProvidersPane } from '../ProvidersPane';

const updateGeneralSettings = vi.hoisted(() => vi.fn((): Promise<void> => Promise.resolve()));
vi.mock('@/lib/api/settings', () => ({ updateGeneralSettings, getConfigConflicts: () => Promise.resolve([]) }));

const adapter = (id: string, name: string, installed: boolean) =>
  ({ id, name, installed, capabilities: {}, models: [] }) as unknown as AdapterInfo;

afterEach(() => {
  resetHostForTesting();
  vi.unstubAllGlobals();
  resetProviderCliStatuses();
});
beforeEach(() => {
  const host = getHost();
  setHostForTesting({
    ...host,
    daemon: { ...host.daemon, port: async () => 31524 },
    app: { ...host.app, getLocalProviderSetupToken: async () => crypto.randomUUID() },
  });
  vi.stubGlobal('fetch', async () => Response.json({ success: true, data: [] }));
  resetAdapters();
  seedAdapters([adapter('claude', 'Claude', true), adapter('gemini', 'Gemini', false)]);
  useSettingsStore.setState({ providers: {}, selectedProvider: 'claude' });
  useSettingsStore.getState().patchGeneral({ defaultAdapterId: null });
});

it('heads the pane with what the last check of the CLI found', async () => {
  await act(async () => render(<ProvidersPane port={31415} />));
  const check = (installed: boolean, source?: AdapterInfo['executableSource']) => {
    act(() => applyAdapterModels('claude', [], 1, installed, undefined, undefined, source));
    return screen.getByTestId('settings-provider-header-claude').textContent;
  };
  expect(check(true)).toBe('ClaudeFound on PATH');
  expect(check(true, 'detected')).toBe('ClaudeFound on PATH');
  expect(check(false, 'config')).toBe('ClaudeYour path does not work');
  expect(check(true, 'config')).toBe('ClaudeUsing your path');
  expect(check(false, 'fallback')).toBe('ClaudeNot installed');
});

it('keeps showing a saved default provider whose CLI is missing', async () => {
  useSettingsStore.getState().patchGeneral({ defaultAdapterId: 'gemini' });
  await act(async () => render(<ProvidersPane port={31415} />));
  expect(screen.getByTestId('settings-default-provider-select')).toHaveTextContent('Gemini');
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
  await act(async () => render(<ProvidersPane port={31415} />));
  const select = screen.getByTestId('settings-default-provider-select');
  fireEvent.click(select);
  await act(async () => fireEvent.click(screen.getByRole('option', { name: 'Claude' })));
  expect(select).toHaveTextContent('Auto (first installed)');
  expect(screen.getByRole('alert')).toHaveTextContent('disk full');
});

it('offers the update without opening the provider', async () => {
  useSettingsStore.setState({ selectedProvider: null });
  applyProviderCliStatus({
    adapterId: 'claude',
    installedVersion: '1',
    latestVersion: '2',
    updateAvailable: true,
    canUpdate: true,
    installMethod: 'npm',
    updateCommand: '',
    checkFailed: false,
  });
  await act(async () => render(<ProvidersPane port={31524} />));
  expect(screen.getByTestId('settings-provider-header-claude')).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByRole('button', { name: 'Update to 2' })).toBeVisible();
});

it('can install, sign in and cancel even with a second provider signed in', async () => {
  let installed = false;
  let running = false;
  const adapters = () => [adapter('claude', 'Claude Code', installed), adapter('codex', 'Codex', true)];
  resetAdapters();
  seedAdapters(adapters());
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/install')) installed = true;
    if (url.endsWith('/sign-in')) running = init.method === 'POST';
    const row = {
      provider: 'claude',
      installed,
      account: 'signed-out',
      installCommand: 'install claude',
      run: running ? { step: 'sign-in', state: 'running' } : undefined,
    };
    const data = url.endsWith('/adapters')
      ? adapters()
      : url.endsWith('/provider-setup')
        ? [row, { provider: 'codex', installed: true, account: 'signed-in' }]
        : row;
    return Response.json({ success: true, data });
  });
  render(<ProvidersPane port={31524} />);
  for (const name of ['Install', 'Sign in', 'Cancel sign-in'])
    fireEvent.click(await screen.findByRole('button', { name }));
  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeVisible();
  expect(screen.getByText('Ask with choices')).toBeVisible();
});

it('keeps local setup actions off a remote worker', async () => {
  const local = getActiveDaemon();
  try {
    setActiveDaemon({ ...local, id: 'remote', kind: 'remote', baseUrl: 'https://worker.invalid' });
    seedAdapters([adapter('claude', 'Claude Code', false)]);
    await act(async () => render(<ProvidersPane port={31524} />));
    expect(screen.getByText(/run this on the worker/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Install' })).toBeNull();
  } finally {
    setActiveDaemon(local);
  }
});

it('gives the blocked reason and instructions instead of running an install', async () => {
  seedAdapters([adapter('claude', 'Claude Code', false)]);
  const row = {
    provider: 'claude',
    installed: false,
    blocked: 'npm is missing.',
    installCommand: 'npm install -g claude',
  };
  vi.stubGlobal('fetch', async () => Response.json({ success: true, data: [row] }));
  render(<ProvidersPane port={31524} />);
  expect(await screen.findByText('npm is missing.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Setup instructions' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Install' })).toBeNull();
});
