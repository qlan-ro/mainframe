import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { CliUpdateRun, ProviderCliStatus } from '@qlan-ro/mainframe-types';
import { applyProviderCliStatus, resetProviderCliStatuses } from '@/store/cli-update';
import { ProviderCliVersion } from '../ProviderCliVersion';

const api = vi.hoisted(() => ({ checkProviderCliUpdate: vi.fn(), updateProviderCli: vi.fn() }));
vi.mock('@/lib/api/cli-update', () => api);

const status = (overrides: Partial<ProviderCliStatus> = {}): ProviderCliStatus => ({
  adapterId: 'claude',
  installedVersion: '1.0.0',
  latestVersion: '1.0.0',
  updateAvailable: false,
  installMethod: 'homebrew',
  updateCommand: 'brew upgrade claude-code',
  canUpdate: true,
  checkFailed: false,
  ...overrides,
});
const available = { updateAvailable: true, latestVersion: '2.0.0' };
const byId = (name: string) => screen.queryByTestId(`settings-claude-cli-${name}`);

beforeEach(() => {
  resetProviderCliStatuses();
  render(<ProviderCliVersion port={31415} adapterId="claude" />);
});

it('appears with the daemon’s status, then checks for an update and starts it', async () => {
  expect(byId('version')).toBeNull();
  act(() => applyProviderCliStatus(status({ checkFailed: true })));
  expect(byId('installed')).toHaveTextContent('Installed 1.0.0');
  expect(byId('latest')).toHaveTextContent('Couldn’t check for updates');
  expect(byId('update-button')).toBeNull();
  expect(screen.queryByText('Up to date')).toBeNull();

  let found!: (value: ProviderCliStatus) => void;
  api.checkProviderCliUpdate.mockReturnValue(new Promise((resolve) => (found = resolve)));
  fireEvent.keyDown(screen.getByRole('button', { name: 'Program options' }), { key: 'Enter' });
  fireEvent.click(byId('check-button')!);
  expect(api.checkProviderCliUpdate).toHaveBeenCalledWith('claude', 31415);
  expect(screen.getByRole('status')).toHaveTextContent('Checking…');
  await act(async () => found(status(available)));
  expect(byId('latest')).toHaveTextContent('Latest 2.0.0');
  expect(byId('update-button')).toHaveTextContent('Update to 2.0.0');

  api.updateProviderCli.mockResolvedValue(status(available));
  await act(async () => fireEvent.click(byId('update-button')!));
  expect(api.updateProviderCli).toHaveBeenCalledWith('claude', 31415);
});

const run = (over: Partial<CliUpdateRun>): Partial<ProviderCliStatus> => ({
  update: { state: 'running', output: 'Fetching…\n', startedAt: 1, permissionDenied: false, ...over },
});
const refused = 'The installer exited with an error.';

it.each<[string, boolean, Partial<ProviderCliStatus>, Record<string, string | RegExp>, string[]]>([
  [
    'running',
    false,
    run({}),
    { 'update-button': 'Update to 2.0.0', output: 'Fetching…' },
    ['manual-command', 'update-result'],
  ],
  [
    'refused for lack of rights',
    true,
    run({ state: 'failed', error: refused, permissionDenied: true }),
    {
      version: /administrator rights/,
      'update-result': refused,
      output: 'Fetching…',
      'manual-command': 'brew upgrade',
    },
    [],
  ],
  [
    'done',
    true,
    run({ state: 'succeeded', versionAfter: '2.0.0' }),
    { 'update-result': /Updated to 2\.0\.0.*Running sessions keep the previous version until they restart/ },
    ['output', 'manual-command'],
  ],
  [
    'impossible for an unknown install',
    false,
    { installMethod: 'unknown', canUpdate: false },
    { version: /can't tell how this CLI was installed/, 'manual-command': 'brew upgrade claude-code' },
    ['update-button'],
  ],
])('when the update is %s, shows its outcome and what to do next', (_name, canStart, over, shown, hidden) => {
  act(() => applyProviderCliStatus(status({ ...available, ...over })));
  for (const [name, text] of Object.entries(shown)) expect(byId(name)).toHaveTextContent(text);
  for (const name of hidden) expect(byId(name)).toBeNull();
  const start = byId('update-button') as HTMLButtonElement | null;
  expect(start !== null && start.getAttribute('aria-disabled') !== 'true').toBe(canStart);
});
