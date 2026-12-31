import { fetchWorker, ok, status, world } from './__tests__/worker-fixture';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import ProjectScreen from '../../app/(tabs)/projects/[project]';
import ProjectsScreen from '../../app/(tabs)/projects';
import ConversationScreen from '../../app/conversation';
import { router } from 'expo-router';
import { Keyboard } from 'react-native';
import { useChatsStore } from '../../store/chats';
import { useTokenRevisions } from '../../lib/token-store';
import { useServersStore } from '../../store/servers';

it('lists every worker without switching and opens only the selected one', async () => {
  const view = render(<ProjectsScreen />);
  await screen.findByText('Garden north');
  fireEvent.click(await screen.findByText('Garden south'));
  view.rerender(<ProjectScreen />);
  const row = await screen.findByRole('button', { name: /Garden south, Coordinator/ });
  expect(screen.queryByText('No thread')).toBeNull();
  expect(useServersStore.getState().activeId).toBe('north');
  fireEvent.click(row);
  view.rerender(<ConversationScreen />);
  await screen.findByText('Connecting to south…');
  expect(screen.queryByText('Transcript home')).toBeNull();
  await waitFor(() => expect(useServersStore.getState().activeId).toBe('south'));
  await status('south', 'connected');
  expect(await screen.findByRole('heading', { name: 'Garden south / Coordinator' })).toBeVisible();
  expect(screen.getByText('Transcript home')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Session menu' }));
  expect(screen.getByText('Find in chat')).toBeVisible();
  expect(screen.queryByText('Rename')).toBeNull();
  expect(useChatsStore.getState().focusedChatId).toBe('home');
  for (const [url, init] of fetchWorker.mock.calls) {
    const worker = new URL(url).hostname.split('.')[0];
    expect(init.method).toBe('GET');
    expect(init.headers).toMatchObject({ Authorization: `Bearer daemon_token_${worker}` });
    if (url.endsWith('/chats/home')) expect(worker).toBe('south');
  }
  await act(async () => useServersStore.getState().setActive('north'));
  expect(screen.queryByText('Transcript home')).toBeNull();
  expect(await screen.findByText(/session is unavailable on south/)).toBeVisible();
});

it('keeps an open chat through a lost connection, and drops it after new pairing', async () => {
  const view = render(<ProjectsScreen />);
  fireEvent.click(await screen.findByText('Garden north'));
  view.rerender(<ProjectScreen />);
  fireEvent.click(await screen.findByRole('button', { name: /Garden north, Iris/ }));
  view.rerender(<ConversationScreen />);
  const transcript = await screen.findByText('Transcript ideas');
  const dismiss = vi.spyOn(Keyboard, 'dismiss');
  await status('north', 'unreachable');
  expect(screen.getByText('Transcript ideas')).toBe(transcript);
  expect(screen.queryByText(/north is offline/)).toBeNull();
  expect(dismiss).not.toHaveBeenCalled();
  await status('north', 'connecting');
  await status('north', 'connected');
  expect(screen.getByText('Transcript ideas')).toBe(transcript);
  await act(async () => useTokenRevisions.setState({ north: 1 }));
  expect(screen.queryByText('Transcript ideas')).toBeNull();
});

it('refuses to open a replacement thread when the directory changes', async () => {
  const view = render(<ProjectsScreen />);
  fireEvent.click(await screen.findByText('Garden north'));
  view.rerender(<ProjectScreen />);
  const row = await screen.findByRole('button', { name: /Garden north, Coordinator/ });
  world.home = 'replacement';
  fireEvent.click(row);
  view.rerender(<ConversationScreen />);
  expect(await screen.findByText(/session is unavailable/)).toBeVisible();
  expect(fetchWorker.mock.calls.some(([url]) => /\/chats\/./.test(url))).toBe(false);
});

it('ignores a directory response from a superseded pairing', async () => {
  let complete!: () => void;
  fetchWorker.mockImplementationOnce(
    async () =>
      new Promise((resolve) => {
        complete = () => resolve(ok([{ id: 'stale', name: 'Old project' }]));
      }),
  );
  render(<ProjectsScreen />);
  await waitFor(() => expect(complete).toBeDefined());
  expect(await screen.findByText('Garden south')).toBeVisible();
  await act(async () => {
    useTokenRevisions.setState({ north: 1 });
    complete();
  });
  expect(await screen.findByText('Garden north')).toBeVisible();
  expect(fetchWorker.mock.calls.some(([url]) => url.includes('/stale/'))).toBe(false);
});

it('lists a healthy worker while another needs pairing', async () => {
  world.unpaired = 'south';
  const list = render(<ProjectsScreen />);
  expect(await screen.findByText('Garden north')).toBeVisible();
  expect(await screen.findByText('south must be paired again')).toBeVisible();
  const push = vi.spyOn(router, 'push');
  fireEvent.click(screen.getByText('south must be paired again'));
  expect(push).toHaveBeenCalledWith({ pathname: '/(tabs)/settings/worker/[id]', params: { id: 'south' } });
  list.unmount();
  expect(useServersStore.getState().activeId).toBe('north');
  expect(fetchWorker.mock.calls.some(([url]) => url.includes('south.example'))).toBe(false);
});

it('keeps known conversations visible offline while another worker remains usable', async () => {
  const view = render(<ProjectsScreen />);
  await screen.findByText('Garden north');
  world.offline = 'north';
  view.unmount();
  const next = render(<ProjectsScreen />);
  fireEvent.click(await screen.findByText('Garden south'));
  next.rerender(<ProjectScreen />);
  expect(await screen.findByRole('button', { name: /Garden south, Iris/ })).toBeEnabled();
  fireEvent.click(screen.getByTestId('nav-bar-back'));
  next.rerender(<ProjectsScreen />);
  fireEvent.click(await screen.findByText('Garden north'));
  next.rerender(<ProjectScreen />);
  const row = await screen.findByRole('button', { name: /Garden north, Iris, Offline/ });
  fireEvent.click(row);
  next.rerender(<ConversationScreen />);
  expect(await screen.findByText('north is offline. Garden north / Iris opens when it reconnects.')).toBeVisible();
  expect(screen.queryByText('Transcript ideas')).toBeNull();
  expect(useServersStore.getState().activeId).toBe('north');
  world.offline = null;
  fireEvent.click(screen.getByText('Retry'));
  expect(await screen.findByText('Transcript ideas')).toBeVisible();
});

it('opens an offline conversation when the active worker reconnects, without going back', async () => {
  const view = render(<ProjectsScreen />);
  fireEvent.click(await screen.findByText('Garden north'));
  view.rerender(<ProjectScreen />);
  const row = await screen.findByRole('button', { name: /Garden north, Iris/ });
  world.offline = 'north';
  await status('north', 'unreachable');
  fireEvent.click(row);
  view.rerender(<ConversationScreen />);
  expect(await screen.findByText('north is offline. Garden north / Iris opens when it reconnects.')).toBeVisible();
  await waitFor(() => expect(fetchWorker.mock.calls.some(([url]) => url.includes('north.example'))).toBe(true));
  world.offline = null;
  await status('north', 'connected');
  expect(await screen.findByText('Transcript ideas')).toBeVisible();
  expect(useChatsStore.getState().focusedChatId).toBe('ideas');
});

it.each([
  {
    name: 'opens it on that worker when its conversation is unchanged',
    change: () => {},
    expectResult: async () => {
      await waitFor(() => expect(useServersStore.getState().activeId).toBe('south'));
      await status('south', 'connected');
      expect(await screen.findByRole('heading', { name: 'Garden south / Coordinator' })).toBeVisible();
      expect(screen.getByText('Transcript home')).toBeVisible();
    },
  },
  {
    name: 'stays put when its conversation changed',
    change: () => (world.home = 'replacement'),
    expectResult: async () => {
      expect(await screen.findByText(/session is unavailable on south/)).toBeVisible();
      expect(screen.queryByText('Retry')).toBeNull();
      expect(useServersStore.getState().activeId).toBe('north');
      expect(fetchWorker.mock.calls.some(([url]) => /\/chats\/./.test(url))).toBe(false);
    },
  },
])('revalidates an offline non-active worker on retry and $name', async ({ change, expectResult }) => {
  const view = render(<ProjectsScreen />);
  fireEvent.click(await screen.findByText('Garden south'));
  view.rerender(<ProjectScreen />);
  const row = await screen.findByRole('button', { name: /Garden south, Coordinator/ });
  world.offline = 'south';
  fireEvent.click(row);
  view.rerender(<ConversationScreen />);
  fireEvent.click(await screen.findByText('Retry'));
  expect(await screen.findByText('south is offline. Retry when it is back online.')).toBeVisible();
  world.offline = null;
  change();
  fireEvent.click(screen.getByText('Retry'));
  await expectResult();
});

it.each([
  ['denied', () => (world.unpaired = 'north')],
  ['replaced', () => useTokenRevisions.setState({ north: 1 })],
])('asks to pair again when the pairing is %s, with no retry or fallback', async (_name, breakPairing) => {
  const view = render(<ProjectsScreen />);
  fireEvent.click(await screen.findByText('Garden north'));
  view.rerender(<ProjectScreen />);
  const row = await screen.findByRole('button', { name: /Garden north, Iris/ });
  world.offline = 'north';
  await status('north', 'unreachable');
  fireEvent.click(row);
  view.rerender(<ConversationScreen />);
  await screen.findByText('Retry');
  world.offline = null;
  await act(async () => breakPairing());
  fireEvent.click(screen.queryByText('Retry') ?? document.body);
  await status('north', 'connected');
  expect(await screen.findByText('Pair north again, then open this session from Projects.')).toBeVisible();
  expect(screen.queryByText('Retry')).toBeNull();
  expect(screen.queryByText('Transcript ideas')).toBeNull();
  expect(useServersStore.getState().activeId).toBe('north');
  expect(fetchWorker.mock.calls.some(([url]) => /\/chats\/./.test(url))).toBe(false);
});

it('offers a retry when a directory fails and restores the list on success', async () => {
  world.offline = 'north';
  const page = render(<ProjectsScreen />);
  const retry = await screen.findByRole('button', { name: 'north is offline. Retry' });
  expect(await screen.findByText('Garden south')).toBeVisible();
  world.offline = null;
  fireEvent.click(retry);
  fireEvent.click(await screen.findByText('Garden north'));
  page.rerender(<ProjectScreen />);
  expect(await screen.findByRole('button', { name: /Garden north, Iris/ })).toBeEnabled();
});

it('finds a worker that is back online while the list stays open', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    world.offline = 'north';
    const page = render(<ProjectsScreen />);
    await screen.findByRole('button', { name: 'north is offline. Retry' });
    world.offline = null;
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    fireEvent.click(await screen.findByText('Garden north'));
    page.rerender(<ProjectScreen />);
    expect(await screen.findByRole('button', { name: /Garden north, Iris/ })).toBeEnabled();
    expect(screen.queryByText(/is offline/)).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
