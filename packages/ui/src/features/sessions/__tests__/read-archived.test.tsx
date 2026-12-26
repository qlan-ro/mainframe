/** Opening an archived session on purpose stays on it and restores nothing, from wherever it was opened. */
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SpotlightPalette } from '@/features/palette/SpotlightPalette';
import { SessionLink } from '@/features/tasks/TaskSession';
import { daemonWs } from '@/lib/daemon/ws-client';
import { resetHostForTesting } from '@/lib/host';
import { useOverlaysStore } from '@/store/overlays';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { useWorkerSessions } from '../runtime/worker-sessions';
import { chat, installWorkers, project, show, workers } from './workers-fixture';

const { local } = workers;
const current = () => screen.getByTestId('on-screen').textContent;
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 100)));

beforeEach(async () => {
  localStorage.clear();
  useWorkerSessions.setState({ workers: {} });
  useSidebarPrefs.setState({ folded: { p: false }, hiddenProjects: [] });
  await installWorkers();
  daemonWs.setPort(4100);
  daemonWs.connect();
  local.projects = [project('p', 'Garden')];
  local.chats = [chat('live', 'Plans', 'p', 20), chat('old', 'Release notes', 'p', 90, { status: 'archived' })];
});

afterEach(() => {
  cleanup();
  daemonWs.disconnect();
  useOverlaysStore.getState().setPaletteOpen(false);
  resetHostForTesting();
  vi.unstubAllGlobals();
});

async function start() {
  show(
    <>
      <SpotlightPalette />
      <SessionLink id="old" />
    </>,
  );
  await waitFor(() => expect(current()).toBe('local/live'));
}

const ways: [string, () => Promise<void>][] = [
  [
    'Search',
    async () => {
      act(() => useOverlaysStore.getState().setPaletteOpen(true));
      fireEvent.change(screen.getByTestId('search-palette-input'), { target: { value: 'release' } });
      fireEvent.click(await screen.findByTestId('search-palette-session-row-old'));
    },
  ],
  [
    'the View menu',
    async () => {
      act(() => useOverlaysStore.getState().setPaletteOpen(true, 'archived'));
      fireEvent.click(await screen.findByTestId('search-palette-session-row-old'));
    },
  ],
  ['a task', async () => void fireEvent.click(screen.getByTestId('task-open-session-old'))],
];

it.each(ways)('stays on an archived session opened from %s, still archived', async (_from, open) => {
  await start();
  await open();
  await waitFor(() => expect(current()).toBe('local/old'));
  await settle();
  expect(current()).toBe('local/old');
  expect(local.changes).toEqual([]);

  act(() => local.update({ id: 'live', title: 'Plans for spring' }));
  await settle();
  expect(current()).toBe('local/old');
});

it('leaves a session that is archived while it is on screen, also one restored just before', async () => {
  local.chats.push(chat('other', 'Ideas', 'p', 30));
  await start();
  act(() => local.update({ id: 'live', status: 'archived' }));
  await waitFor(() => expect(current()).toBe('local/other'));

  fireEvent.click(screen.getByTestId('task-open-session-old'));
  await waitFor(() => expect(current()).toBe('local/old'));
  act(() => local.update({ id: 'old', status: 'active' }));
  await settle();
  expect(current()).toBe('local/old');
  act(() => local.update({ id: 'old', status: 'archived' }));
  await waitFor(() => expect(current()).toBe('local/other'));
});
