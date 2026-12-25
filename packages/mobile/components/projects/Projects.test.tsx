import { fetchWorker, session, status, world } from '../conversations/__tests__/worker-fixture';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import ProjectsScreen from '../../app/(tabs)/projects';
import ConversationScreen from '../../app/conversation';
import WorkersScreen from '../../app/workers';
import { useServersStore } from '../../store/servers';

const rowsIn = (testID: string) =>
  [...screen.getByTestId(testID).querySelectorAll('button')].map((row) => row.getAttribute('aria-label'));

it('joins one project across workers: coordinator, bots, then sessions by recency, each on its own worker', async () => {
  world.sameName = true;
  world.sessions = [session('scratch', 'Loose idea', 0, { projectId: 'mainframe-no-project', noProject: true })];
  const view = render(<ProjectsScreen />);
  fireEvent.click(await screen.findByText('Personal'));
  expect(rowsIn('project-group-personal')).toHaveLength(2);
  fireEvent.click(screen.getByTestId('nav-bar-back'));
  fireEvent.click(await screen.findByText('Other sessions'));
  expect(rowsIn('project-group-other')[0]).toMatch(/^Other sessions, Loose idea/);
  fireEvent.click(screen.getByTestId('nav-bar-back'));
  fireEvent.click(await screen.findByText('Garden'));
  await screen.findByRole('button', { name: /Plan from north/ });
  await screen.findByRole('button', { name: /Plan from south/ });
  expect(rowsIn('project-group-name:garden').map((label) => label?.split(',')[1]?.trim())).toEqual([
    'Home · Atlas',
    'Home · Atlas',
    'Iris',
    'Iris',
    'Plan from south',
    'Plan from north',
  ]);

  fireEvent.click(screen.getByRole('button', { name: /Plan from south/ }));
  view.rerender(<ConversationScreen />);
  await waitFor(() => expect(useServersStore.getState().activeId).toBe('south'));
  await status('south', 'connected');
  expect(await screen.findByText('Transcript plan-south')).toBeVisible();
});

it('shows a project’s five latest sessions until asked for the rest', async () => {
  world.offline = 'south';
  world.sessions = Array.from({ length: 6 }, (_, n) => session(`s${n}`, `Bed ${n}`, 20 + n));
  render(<ProjectsScreen />);
  fireEvent.click(await screen.findByText('Garden north'));
  expect(await screen.findByRole('button', { name: /Bed 5/ })).toBeVisible();
  expect(screen.queryByRole('button', { name: /Bed 0/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show 2 more in Garden north' }));
  expect(screen.getByRole('button', { name: /Bed 0/ })).toBeVisible();
  expect(screen.getByRole('button', { name: /Plan from north/ })).toBeVisible();
});

it('disconnects one worker, blocks only its chats and connects it again from the chat', async () => {
  const list = render(<ProjectsScreen />);
  await screen.findByText('Garden south');
  list.unmount();
  const workers = render(<WorkersScreen />);
  fireEvent.click(screen.getByRole('button', { name: 'Disconnect south' }));
  expect(screen.getByRole('button', { name: 'Connect south' })).toBeVisible();
  workers.unmount();

  fetchWorker.mockClear();
  const view = render(<ProjectsScreen />);
  expect(await screen.findByText('south is disconnected. Connect')).toBeVisible();
  fireEvent.click(await screen.findByText('Garden south'));
  const blocked = screen.getByRole('button', { name: /Garden south, Iris, Disconnected/ });
  await waitFor(() => expect(fetchWorker).toHaveBeenCalled());

  fireEvent.click(blocked);
  view.rerender(<ConversationScreen />);
  expect(screen.getByText('south is disconnected from this phone. Connect it to open Iris.')).toBeVisible();
  expect(fetchWorker.mock.calls.some(([url]) => url.includes('south.example'))).toBe(false);
  fireEvent.click(screen.getByText('Connect'));
  await waitFor(() => expect(useServersStore.getState().activeId).toBe('south'));
  await status('south', 'connected');
  expect(await screen.findByText('Transcript ideas')).toBeVisible();
});

it('says which bot waits: a request in its chat, or a proposal its coordinator made', async () => {
  world.offline = 'south';
  world.sessions = [session('ideas', 'Iris', 3, { displayStatus: 'waiting' })];
  const view = render(<ProjectsScreen />);
  expect(await screen.findByRole('button', { name: /Garden north, Iris, Needs you/ })).toBeVisible();
  expect(screen.getByTestId('group-header')).toBeVisible();
  expect(screen.queryByRole('button', { name: /Home · Atlas/ })).toBeNull();
  view.unmount();
  world.homeWaits = true;
  render(<ProjectsScreen />);
  expect(await screen.findByRole('button', { name: /Home · Atlas, Needs you/ })).toBeVisible();
});

it('still says that a coordinator waits when its chat is too old for the session list', async () => {
  world.offline = 'south';
  world.home = 'unlisted';
  world.proposals = [{ id: 'h1', status: 'pending', chatId: null }];
  render(<ProjectsScreen />);
  expect(await screen.findByRole('button', { name: /Home · Atlas, Needs you/ })).toBeVisible();
});

it('lists a session that waits before newer ones', async () => {
  world.offline = 'south';
  world.sessions = [
    ...Array.from({ length: 6 }, (_, n) => session(`s${n}`, `Bed ${n}`, 20 + n)),
    session('asks', 'Asks first', 2, { displayStatus: 'waiting' }),
  ];
  render(<ProjectsScreen />);
  expect(await screen.findByRole('button', { name: /Asks first, Needs you/ })).toBeVisible();
});

it.each([
  { listed: 3, text: 'No conversations yet.' },
  { listed: 100, text: 'No recent conversations. Any older ones are in Sessions.' },
])('says “$text” of an empty project when its worker listed $listed sessions', async ({ listed, text }) => {
  world.offline = 'south';
  world.empty = 'Attic';
  world.sessions = Array.from({ length: listed }, (_, n) => session(`s${n}`, `Bed ${n}`, 0));
  render(<ProjectsScreen />);
  fireEvent.click(await screen.findByText('Attic'));
  expect(await screen.findByText(text)).toBeVisible();
});
