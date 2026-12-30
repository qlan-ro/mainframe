/** The fields behind New bot's one line open when they are what keeps the bot from being created. */
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { projectBots } from '@/lib/api/project-bots';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { useWorkerSessions } from '@/features/sessions/runtime/worker-sessions';
import { confirmWorkerBinding } from '@/features/sessions/run-on/worker-bindings';
import { seedAdapters, useAdaptersStore } from '@/store/adapters';
import { resetBotDirectories } from '../bot-directory';
import { NewBotDialog } from '../NewBotDialog';
import { setDefaultWorker, usePlacement } from '../placement/placement-store';

vi.mock('@/lib/api/project-bots', () => ({ projectBots: { list: vi.fn(), create: vi.fn(), skills: vi.fn() } }));
vi.mock('@/lib/host', () => ({
  getHost: () => ({
    daemons: {
      list: async () => [{ id: 'studio', kind: 'remote', label: 'Studio', host: 'studio.example' }],
      getToken: async () => 'token',
    },
  }),
}));

const provider = (id: string, name: string, installed: boolean) =>
  ({ id, name, installed, description: '', models: [], capabilities: {} }) as unknown as AdapterInfo;

function openForm() {
  render(
    <DaemonPortProvider port={41000}>
      <NewBotDialog id="p" close={vi.fn()} />
    </DaemonPortProvider>,
  );
}
const runsOn = () => screen.queryByRole('combobox', { name: 'Runs on' });

beforeEach(() => {
  setActiveDaemon({ id: 'local', kind: 'local', label: 'This Mac', baseUrl: 'http://127.0.0.1:1', token: null });
  vi.mocked(projectBots.list).mockRejectedValue(new Error('offline'));
});
afterEach(() => {
  cleanup();
  resetBotDirectories();
  useAdaptersStore.setState({ byId: {} });
  usePlacement.setState({ defaultWorker: undefined });
  useWorkerSessions.setState({ workers: {} });
  localStorage.clear();
  vi.unstubAllGlobals();
});

it('opens Runs on when the default worker is offline, and stays open for the person who changes it', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Network down')));
  seedAdapters([provider('claude', 'Claude Code', true)]);
  setDefaultWorker('studio');
  confirmWorkerBinding({ originWorkerId: 'local', originProjectId: 'p', workerId: 'studio' }, 'sp');
  useWorkerSessions.setState({ workers: { studio: { items: [], projects: [], online: false } } } as never);
  openForm();
  expect(
    await screen.findByRole('button', { name: 'Claude Code · Studio (offline) · This project · No skills' }),
  ).toHaveAttribute('aria-expanded', 'false');
  await userEvent.type(screen.getByTestId('bot-name'), 'Finch');
  expect(runsOn()).toBeNull();
  await userEvent.click(screen.getByTestId('bot-create'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Studio is offline or unreachable.');
  await userEvent.click(runsOn()!);
  await userEvent.click(screen.getByRole('option', { name: 'This Mac' }));
  expect(runsOn()).toHaveTextContent('This Mac');
  expect(runsOn()).toBeVisible();
});

it('stays one line while providers load, and folds again once a missing one turns out to be installed', async () => {
  openForm();
  expect(runsOn()).toBeNull();
  act(() => seedAdapters([provider('codex', 'Codex', false)]));
  expect(runsOn()).toBeVisible();
  act(() => seedAdapters([provider('codex', 'Codex', true)]));
  expect(runsOn()).toBeNull();
  expect(screen.getByTestId('bot-setup')).toHaveTextContent('Codex · This Mac · This project · No skills');
});
