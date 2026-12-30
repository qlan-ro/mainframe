import { ActiveDaemonProvider } from '@/features/daemon/active-daemon-context';
import { SettingsContent } from '../../../SettingsContent';
import { SettingsResults } from '../../../SettingsResults';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { getHost, setHostForTesting, resetHostForTesting } from '@/lib/host';
import { applyProviderCliStatus, resetProviderCliStatuses } from '@/store/cli-update';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { useSettingsStore } from '@/store/settings';
import { applyAdapterModels, resetAdapters, seedAdapters } from '@/store/adapters';
import userEvent from '@testing-library/user-event';
import { group, options, pick } from '../../shared/select-test';
import { ProvidersPane } from '../ProvidersPane';

const updateGeneralSettings = vi.hoisted(() => vi.fn((): Promise<void> => Promise.resolve()));
vi.mock('@/lib/api/settings', () => ({
  updateProviderSettings: async () => {},
  updateGeneralSettings,
  getConfigConflicts: () => Promise.resolve([]),
}));

const adapter = (id: string, name: string, installed: boolean) =>
  ({ id, name, installed, capabilities: {}, models: [] }) as unknown as AdapterInfo;

const BOTH = [adapter('claude', 'Claude', true), adapter('codex', 'Codex', true), adapter('gemini', 'Gemini', false)];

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

it('asks for a default provider only when there is more than one', async () => {
  await act(async () => render(<ProvidersPane port={31415} />));
  expect(screen.queryByText('Provider')).toBeNull();
  act(() => seedAdapters(BOTH));
  expect(group('Provider')).toHaveTextContent('Auto (first installed)');
});

it('keeps showing a saved default provider whose CLI is missing', async () => {
  useSettingsStore.getState().patchGeneral({ defaultAdapterId: 'gemini' });
  await act(async () => render(<ProvidersPane port={31415} />));
  expect(group('Provider')).toHaveTextContent('Gemini');
});

it('picks the default provider among the installed ones, or clears it with Auto', async () => {
  seedAdapters(BOTH);
  await act(async () => render(<ProvidersPane port={31415} />));
  const choose = async (name: string) => {
    const option = pick('Provider', name);
    await act(async () => fireEvent.click(option));
  };
  expect(group('Provider')).toHaveTextContent('Auto (first installed)');
  expect(options('Provider').map((item) => item.textContent)).toEqual(['Auto (first installed)', 'Claude', 'Codex']);
  fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
  await choose('Claude');
  expect(updateGeneralSettings).toHaveBeenLastCalledWith(31415, { defaultAdapterId: 'claude' });
  expect(useSettingsStore.getState().general.defaultAdapterId).toBe('claude');
  expect(group('Provider')).toHaveTextContent('Claude');

  await choose('Auto (first installed)');
  expect(updateGeneralSettings).toHaveBeenLastCalledWith(31415, { defaultAdapterId: null });
  expect(useSettingsStore.getState().general.defaultAdapterId).toBeNull();
});

it('keeps the old default provider and says which one still applies when saving a new one fails', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  updateGeneralSettings.mockRejectedValueOnce(new Error('disk full'));
  seedAdapters(BOTH);
  await act(async () => render(<ProvidersPane port={31415} />));
  const option = pick('Provider', 'Claude');
  await act(async () => fireEvent.click(option));
  expect(group('Provider')).toHaveTextContent('Auto (first installed)');
  expect(screen.getByText('Not saved, still “Auto (first installed)”. disk full')).toHaveAttribute('role', 'alert');
});

it('leaves the next worker’s default provider alone when the last one answers late', async () => {
  seedAdapters(BOTH);
  const local = getActiveDaemon();
  let answer!: () => void;
  updateGeneralSettings.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  await act(async () => render(<ProvidersPane port={31415} />));
  fireEvent.click(pick('Provider', 'Claude'));
  try {
    act(() => setActiveDaemon({ ...local, id: 'next' }));
    await act(async () => answer());
    expect(useSettingsStore.getState().general.defaultAdapterId).toBeNull();
  } finally {
    setActiveDaemon(local);
  }
});

it('says when the sign-in could not be checked, instead of only offering to sign in', async () => {
  const row = { provider: 'claude', installed: true, account: 'unknown' };
  vi.stubGlobal('fetch', async (url: string) =>
    Response.json({
      success: true,
      data: url.endsWith('/provider-setup') ? [row] : [adapter('claude', 'Claude', true)],
    }),
  );
  render(<ProvidersPane port={31524} />);
  expect(await screen.findByText('Couldn’t check whether Claude Code is signed in.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Sign in…' })).toBeVisible();
});

it('copies the path of the program that runs', async () => {
  const user = userEvent.setup();
  const path = '/opt/homebrew/bin/claude';
  useSettingsStore.setState({ providers: { claude: { resolvedExecutable: { path, valid: true } } as never } });
  await act(async () => render(<ProvidersPane port={31524} />));
  await user.click(screen.getByTestId('settings-claude-program'));
  await user.click(screen.getByRole('menuitem', { name: 'Copy path' }));
  expect(await navigator.clipboard.readText()).toBe(path);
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
  for (const name of ['Install', 'Sign in…', 'Cancel sign-in'])
    fireEvent.click(await screen.findByRole('button', { name }));
  expect(await screen.findByRole('button', { name: 'Sign in…' })).toBeVisible();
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

function seedCodex() {
  seedAdapters([
    {
      ...adapter('codex', 'Codex', true),
      models: [{ id: 'gpt', label: 'GPT', isDefault: true, supportsPersonality: true }],
    },
  ]);
  useSettingsStore.setState({ providers: { codex: { defaultModel: 'gpt' } } });
}
it('edits just the matching Codex control without expanding a provider first', async () => {
  seedCodex();
  const results = (query: string) => <SettingsResults query={query} port={31524} waiting={null} />;
  const view = render(results('Reasoning summary'));
  const option = pick('Reasoning summary', 'Concise');
  await act(async () => fireEvent.click(option));
  expect(useSettingsStore.getState().providers.codex?.reasoningSummary).toBe('concise');
  view.rerender(results('Codex personality'));
  expect(group('Personality')).toBeEnabled();
  expect(screen.queryByText('Reasoning summary')).toBeNull();
  expect(screen.queryByText('Permissions')).toBeNull();
  view.rerender(results('Find in chat'));
  expect(screen.getByTestId('settings-keybinding-record-chat.find')).toBeEnabled();
  expect(screen.queryByTestId('settings-keybinding-record-chat.stop')).toBeNull();
});

it('finds every displayed settings row by its own name', async () => {
  seedCodex();
  vi.stubGlobal('fetch', async (url: string) =>
    Response.json({
      success: true,
      data: String(url).endsWith('/external-mcp/clients') ? { clients: [], endpoint: '' } : [],
    }),
  );
  const view = render(<></>, { wrapper: ActiveDaemonProvider });
  const names = new Set<string>();
  for (const tab of [
    'general',
    'chat',
    'notifications',
    'history',
    'providers',
    'codex',
    'voice',
    'remote-access',
  ] as const) {
    const activeTab = tab === 'codex' ? 'providers' : tab;
    await act(async () => {
      if (tab === 'codex') useSettingsStore.setState({ selectedProvider: 'codex' });
      view.rerender(<SettingsContent activeTab={activeTab} port={31524} />);
    });
    for (const row of view.container.querySelectorAll<HTMLElement>('[data-setting-row]')) {
      if (row.dataset.settingRow) names.add(row.dataset.settingRow);
    }
  }
  expect(names).toContain('Personality');
  for (const query of names) {
    await act(async () => view.rerender(<SettingsResults query={query} port={31524} waiting={null} />));
    const results = view.container.querySelectorAll<HTMLElement>('[data-setting-row]');
    expect(
      Array.from(results, (row) => row.dataset.settingRow),
      query,
    ).toContain(query);
  }
}, 15000);
