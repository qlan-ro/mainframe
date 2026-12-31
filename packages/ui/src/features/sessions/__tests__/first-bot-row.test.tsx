/** The row above the projects while no bot without a project stands there. */
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import { resetHostForTesting } from '@/lib/host';
import { useDirectory } from '../../projects/bot-listings';
import { resetWorkerRetries } from '../runtime/worker-feed';
import { useWorkerSessions } from '../runtime/worker-sessions';
import { chat, installWorkers, project, show, workers } from './workers-fixture';

const { local, studio } = workers;
const bot = (id: string) =>
  ({ id, name: id, chatId: null, coordinator: false, face: 'pip', shared: false, removedAt: null }) as ProjectBot;
const lead = { ...bot('Coordinator'), coordinator: true };

beforeEach(async () => {
  localStorage.clear();
  resetWorkerRetries();
  useDirectory.setState({ entries: new Map() });
  useWorkerSessions.setState({ workers: {} });
  await installWorkers();
  local.projects = [project('web', 'Web')];
  local.chats = [chat('own', 'Own work', 'web', 0)];
});
afterEach(() => {
  cleanup();
  resetHostForTesting();
  vi.unstubAllGlobals();
});

it.each([
  { has: 'no bot', web: [lead], says: 'Create your first bot' },
  { has: 'only a project’s bot', web: [lead, bot('Finch')], says: 'New bot' },
])('says what the + does while there is $has', async ({ web, says }) => {
  local.botsIn = { web, [NO_PROJECT]: [] };
  const release = local.hold('/api/projects/web/bots');
  show();
  await screen.findByTestId('project-home-web');
  expect(screen.queryByTestId('sidebar-new-bot')).toBeNull();
  release();
  expect(await screen.findByRole('button', { name: says })).toBe(screen.getByTestId('sidebar-new-bot'));
  expect(screen.queryByRole('group', { name: 'Bots without a project' })).toBeNull();
});

it('keeps a new bot’s form open when a first bot turns up on another worker', async () => {
  local.botsIn = { web: [lead], [NO_PROJECT]: [] };
  studio.botsIn = { [NO_PROJECT]: [bot('Wren')] };
  const release = studio.hold(`/api/projects/${NO_PROJECT}/bots`);
  show();
  fireEvent.click(await screen.findByTestId('sidebar-new-bot'));
  fireEvent.change(await screen.findByTestId('bot-name'), { target: { value: 'Robin' } });
  release();
  await waitFor(() => expect(screen.getByTestId(/^bot-face-studio/)).toBeInTheDocument());
  expect(screen.getByTestId('bot-name')).toHaveValue('Robin');
});
