import { fetchWorker, session, status, world } from '../conversations/__tests__/worker-fixture';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import ProjectScreen from '../../app/(tabs)/projects/[project]';
import ProjectsScreen from '../../app/(tabs)/projects';
import ConversationScreen from '../../app/conversation';
import { router } from 'expo-router';
import { useServersStore } from '../../store/servers';
import { useToastStore } from '../../store/toast';

const setSessionTitle = vi.hoisted(() => vi.fn(async (_id: string, title: string) => title));
vi.mock('../../lib/acp-session', () => ({
  connectFacade: async () => ({ setSessionTitle, disconnect() {} }),
}));

const rowsIn = (testID: string) =>
  [...screen.getByTestId(testID).querySelectorAll('button')].map((row) => row.getAttribute('aria-label'));

it('joins one project across workers: coordinator, bots, then sessions by recency, each on its own worker', async () => {
  world.sameName = true;
  world.sessions = [session('scratch', 'Loose idea', 0, { projectId: 'mainframe-no-project', noProject: true })];
  const view = render(<ProjectsScreen />);
  const push = vi.spyOn(router, 'push');
  fireEvent.click(await screen.findByTestId('conversation-south-aide'));
  expect(push).toHaveBeenCalledWith({
    pathname: '/conversation',
    params: expect.objectContaining({ workerId: 'south', chatId: 'aide' }),
  });
  expect(rowsIn('project-summary-personal')).toHaveLength(2);
  fireEvent.click(await screen.findByText('Other sessions'));
  view.rerender(<ProjectScreen />);
  expect(rowsIn('project-group-other')[0]).toMatch(/^Other sessions, Loose idea/);
  fireEvent.click(screen.getByTestId('nav-bar-back'));
  view.rerender(<ProjectsScreen />);
  fireEvent.click(await screen.findByText('Garden'));
  view.rerender(<ProjectScreen />);
  await screen.findByRole('button', { name: /Plan from north/ });
  await screen.findByRole('button', { name: /Plan from south/ });
  expect(rowsIn('project-group-name:garden').map((label) => label?.split(',')[1]?.trim())).toEqual([
    'Coordinator',
    'Coordinator',
    'Iris',
    'Iris',
    'Plan from south',
    'Plan from north',
  ]);
  expect(rowsIn('project-group-name:garden')[0]).toBe('Garden, Coordinator, north, Idle');

  fireEvent.click(screen.getByRole('button', { name: /Plan from south/ }));
  view.rerender(<ConversationScreen />);
  await waitFor(() => expect(useServersStore.getState().activeId).toBe('south'));
  await status('south', 'connected');
  expect(await screen.findByText('Transcript plan-south')).toBeVisible();
  expect(screen.getByText('Garden · fix-south · south')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Session menu' }));
  for (const action of ['Find in chat', 'Rename', 'Pin', 'Open in sandbox', 'Archive']) {
    expect(screen.getByText(action)).toBeVisible();
  }
  await status('south', 'unreachable');
  expect(screen.queryByText('Rename')).toBeNull();
});

it('lists a bot without a project once per worker, beside the assistant, and opens its chat', async () => {
  world.offline = 'south';
  world.projectless = [{ id: 'finch', name: 'Finch', coordinator: false, shared: false, chatId: 'finch-chat' }];
  world.sessions = [
    session('finch-chat', 'Finch', 0, { projectId: 'mainframe-no-project', noProject: true, displayStatus: 'waiting' }),
  ];
  const view = render(<ProjectsScreen />);
  expect(await screen.findByTestId('waiting-north-finch-chat')).toHaveTextContent('FinchBot');
  expect(rowsIn('project-summary-personal').map((label) => label?.split(',')[1]?.trim())).toEqual([
    'Personal assistant',
    'Finch',
  ]);
  expect(screen.queryByText('Other sessions')).toBeNull();
  fireEvent.click(screen.getByTestId('conversation-north-finch-chat'));
  view.rerender(<ConversationScreen />);
  await status('north', 'connected');
  expect(await screen.findByText('Transcript finch-chat')).toBeVisible();
});

it('keeps a rename through a connection drop and saves it to the opened session', async () => {
  const view = render(<ProjectsScreen />);
  fireEvent.click(await screen.findByText('Garden south'));
  view.rerender(<ProjectScreen />);
  fireEvent.click(await screen.findByRole('button', { name: /Plan from south/ }));
  view.rerender(<ConversationScreen />);
  await waitFor(() => expect(useServersStore.getState().activeId).toBe('south'));
  await status('south', 'connected');
  fireEvent.click(await screen.findByRole('button', { name: 'Session menu' }));
  fireEvent.click(screen.getByText('Rename'));
  const input = () => screen.getByTestId('rename-session-sheet-input');
  fireEvent.change(input(), { target: { value: 'A new plan' } });
  await status('south', 'unreachable');
  expect(input()).toHaveValue('A new plan');
  await status('south', 'connected');
  fireEvent.click(screen.getByTestId('rename-session-sheet-save'));
  await waitFor(() => expect(setSessionTitle).toHaveBeenCalledExactlyOnceWith('plan-south', 'A new plan'));
});

it('shows a project’s five latest sessions until asked for the rest', async () => {
  world.offline = 'south';
  world.sessions = Array.from({ length: 6 }, (_, n) => session(`s${n}`, `Bed ${n}`, 20 + n));
  const page = render(<ProjectsScreen />);
  fireEvent.click(await screen.findByText('Garden north'));
  page.rerender(<ProjectScreen />);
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
  useServersStore.getState().setDisconnected('south', true);
  fetchWorker.mockClear();
  const view = render(<ProjectsScreen />);
  expect(screen.queryByText('south is disconnected. Connect')).toBeNull();
  fireEvent.click(await screen.findByText('Garden south'));
  view.rerender(<ProjectScreen />);
  const blocked = screen.getByRole('button', { name: /Garden south, Iris, Disconnected/ });
  await waitFor(() => expect(fetchWorker).toHaveBeenCalled());

  fireEvent.click(blocked);
  view.rerender(<ConversationScreen />);
  expect(
    screen.getByText('south is disconnected from this phone. Connect it to open Garden south / Iris.'),
  ).toBeVisible();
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
  expect(await screen.findByRole('button', { name: 'Garden north / Iris, Bot' })).toBeVisible();
  expect(screen.getByTestId('group-header')).toBeVisible();
  expect(screen.queryByRole('button', { name: /Coordinator/ })).toBeNull();
  view.unmount();
  world.homeWaits = true;
  render(<ProjectsScreen />);
  expect(await screen.findByRole('button', { name: 'Garden north / Coordinator' })).toBeVisible();
});

it('still says that a coordinator waits when its chat is too old for the session list', async () => {
  world.offline = 'south';
  world.home = 'unlisted';
  world.coordinator = 'Nova';
  world.proposals = [{ id: 'h1', status: 'pending', chatId: null }];
  render(<ProjectsScreen />);
  expect(await screen.findByRole('button', { name: 'Garden north / Nova, Coordinator' })).toBeVisible();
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
  { listed: 3, text: 'No sessions yet.' },
  { listed: 100, text: 'No recent sessions. Any older ones are in Sessions.' },
])('says “$text” of an empty project when its worker listed $listed sessions', async ({ listed, text }) => {
  world.offline = 'south';
  world.empty = 'Attic';
  world.sessions = Array.from({ length: listed }, (_, n) => session(`s${n}`, `Bed ${n}`, 0));
  const page = render(<ProjectsScreen />);
  fireEvent.click(await screen.findByText('Attic'));
  page.rerender(<ProjectScreen />);
  expect(await screen.findByText(text)).toBeVisible();
});

it('offers a way back to a worker when all are disconnected and no projects are cached', async () => {
  useServersStore.setState({ disconnected: ['north', 'south'] });
  const push = vi.spyOn(router, 'push');
  render(<ProjectsScreen />);
  fireEvent.click(await screen.findByRole('button', { name: 'north is disconnected. Connect' }));
  expect(push).toHaveBeenCalledWith({ pathname: '/(tabs)/settings/worker/[id]', params: { id: 'north' } });
});

it('names waiting requests in both lists and gives an unlisted bot an idle state', async () => {
  world.offline = 'south';
  const waiting = { displayStatus: 'waiting' };
  world.sessions = [
    session('ideas', 'Iris', 3, { ...waiting, waitingReason: 'permission' }),
    session('ask', 'Pick one', 2, { ...waiting, waitingReason: 'question' }),
    session('plan', 'Review', 1, { ...waiting, waitingReason: 'plan' }),
  ];
  const view = render(<ProjectsScreen />);
  for (const [id, reason] of [
    ['ideas', 'Permission'],
    ['ask', 'Question'],
    ['plan', 'Plan'],
  ] as const) {
    expect(await screen.findByTestId('waiting-north-' + id)).toHaveTextContent(reason);
    expect(screen.getByTestId('conversation-north-' + id)).toHaveTextContent(reason);
  }
  fireEvent.click(screen.getByText('Garden north'));
  view.rerender(<ProjectScreen />);
  expect(screen.getByTestId('conversation-north-ideas')).toHaveTextContent('Permission');
  expect(screen.getByTestId('conversation-north-home')).toHaveTextContent('Idle');
});

const projects = () =>
  screen
    .getAllByTestId(/^project-summary-/)
    .map((card) => card.querySelector('button')!.getAttribute('aria-label')!.split(',')[0]);

it('puts what was used last first, a pinned project above it and a hidden one behind a row that says it waits', async () => {
  world.sessions = [
    (worker) => session('new', 'Newest', worker === 'south' ? 30 : 20)(worker),
    (worker) => session('ask', 'Pick one', 3, worker === 'north' ? { displayStatus: 'waiting' } : {})(worker),
  ];
  world.empty = 'Attic';
  const view = render(<ProjectsScreen />);
  await waitFor(() => expect(projects().slice(-3)).toEqual(['Garden south', 'Garden north', 'Attic']));
  const hold = (name: RegExp, action: string) => {
    fireEvent.contextMenu(screen.getByRole('button', { name }));
    fireEvent.click(screen.getByText(action));
  };
  hold(/^Attic/, 'Pin');
  expect(projects().slice(-3)).toEqual(['Attic', 'Garden south', 'Garden north']);
  hold(/^Garden north$/, 'Hide');
  expect(projects().slice(-2)).toEqual(['Attic', 'Garden south']);
  fireEvent.click(screen.getByRole('button', { name: /^Show 1 project, 1 needs you$/ }));
  hold(/^Garden north$/, 'Show in the list');
  expect(screen.queryByText('Hidden on your Mac')).toBeNull();
  expect(projects().slice(-3)).toEqual(['Attic', 'Garden south', 'Garden north']);

  await waitFor(() => expect(world.places['p-north']).toEqual({ hidden: false }));
  expect(world.places['p-empty']!.pinnedAt).toBeDefined();
  world.places = { 'p-south': { hidden: true }, 'p-north': { pinnedAt: '2026-12-20T09:00:00Z' } };
  view.unmount();
  render(<ProjectsScreen />);
  await waitFor(() => expect(projects().slice(-2)).toEqual(['Garden north', 'Attic']));
  expect(screen.getByText('Hidden on your Mac')).toBeVisible();
});

it('puts a project back when its worker does not take the change', async () => {
  world.offline = 'south';
  render(<ProjectsScreen />);
  await screen.findByText('Garden north');
  world.offline = 'north';
  fireEvent.contextMenu(screen.getByRole('button', { name: /^Garden north/ }));
  fireEvent.click(screen.getByText('Hide'));
  await waitFor(() => expect(useToastStore.getState().message).toBe('Couldn’t hide Garden north on north'));
  expect(screen.queryByText('Hidden on your Mac')).toBeNull();
});
