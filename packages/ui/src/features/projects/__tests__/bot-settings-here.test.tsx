// @vitest-environment jsdom
/** "Bot settings" in the sidebar, while something else is on screen. */
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import { resetHostForTesting } from '@/lib/host';
import { mfToast } from '@/lib/toast';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { chat, installWorkers, project, show, workers } from '../../sessions/__tests__/workers-fixture';
import { endTurn } from '../../sessions/navigation-turn';
import { resetWorkerRetries } from '../../sessions/runtime/worker-feed';
import { useWorkerSessions } from '../../sessions/runtime/worker-sessions';
import { resetBotDirectories } from '../bot-directory';
import { coordinatorSlot, pinConversation, readPlacement, usePlacement } from '../placement/placement-store';
import { useProjectSettings } from '../project-settings-store';

const { local, den } = workers;

beforeEach(async () => {
  localStorage.clear();
  endTurn();
  resetWorkerRetries();
  resetBotDirectories();
  usePlacement.setState(readPlacement());
  useWorkerSessions.setState({ workers: {} });
  useSidebarPrefs.setState({ folded: {}, pinnedProjects: [], hiddenProjects: [], families: {} });
  useProjectSettings.setState({ projectId: undefined, tab: 'general' });
  await installWorkers();
  local.projects = [project('p-local', 'Northwind')];
  local.chats = [chat('own', 'Own work', 'p-local', 20), chat('own-home', 'Lead', 'p-local', 60)];
  local.bots = [{ id: 'lead', name: 'Lead', coordinator: true, chatId: 'own-home' }] as ProjectBot[];
  show();
  await waitFor(() => expect(onScreen()).toBe('local/own'));
});
afterEach(() => {
  cleanup();
  resetHostForTesting();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const onScreen = () => screen.getByTestId('on-screen').textContent;
const settings = () => useProjectSettings.getState();
async function pickBotSettings() {
  fireEvent.click(await screen.findByTestId('project-bots-p-local'));
  fireEvent.click(await screen.findByTestId('project-bots-settings-p-local'));
}

it('opens the project’s own page, which the settings cover, on its bots', async () => {
  await pickBotSettings();
  await waitFor(() => expect(onScreen()).toBe('local/own-home'));
  await waitFor(() => expect(settings()).toMatchObject({ projectId: 'p-local', tab: 'bots' }));
});

it('stays on this worker when the project’s coordinator talks on another one', async () => {
  pinConversation(coordinatorSlot({ workerId: 'local', projectId: 'p-local' }), {
    workerId: 'den',
    projectId: 'p-garden',
    chatId: 'den-home',
  });
  await pickBotSettings();
  await waitFor(() => expect(onScreen()).toBe('local/own-home'));
  await waitFor(() => expect(settings().projectId).toBe('p-local'));
  expect(den.changes).toEqual([]);
});

it('only turns to the bots when the project’s settings are open already', async () => {
  settings().open('p-local', 'members');
  await pickBotSettings();
  expect(settings()).toMatchObject({ projectId: 'p-local', tab: 'bots' });
  expect(local.changes).toEqual([]);
  expect(onScreen()).toBe('local/own');
});

it('says what went wrong and opens no settings when the worker doesn’t answer', async () => {
  const said = vi.spyOn(mfToast, 'error');
  fireEvent.click(await screen.findByTestId('project-bots-p-local'));
  const item = await screen.findByTestId('project-bots-settings-p-local');
  local.online = false;
  fireEvent.click(item);
  await waitFor(() => expect(said).toHaveBeenCalledWith('Couldn’t open project settings', expect.anything()));
  expect(settings().projectId).toBeUndefined();
});
