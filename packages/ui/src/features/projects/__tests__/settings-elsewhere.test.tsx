// @vitest-environment jsdom
/** Project settings from a project's menu, whichever worker has the project. */
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { resetHostForTesting } from '@/lib/host';
import { mfToast } from '@/lib/toast';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { chat, installWorkers, project, show, workers } from '../../sessions/__tests__/workers-fixture';
import { endTurn } from '../../sessions/navigation-turn';
import { resetWorkerRetries } from '../../sessions/runtime/worker-feed';
import { useWorkerSessions } from '../../sessions/runtime/worker-sessions';
import { coordinatorSlot, pinConversation, readPlacement, usePlacement } from '../placement/placement-store';
import { useProjectSettings } from '../project-settings-store';

const { local, den } = workers;
const lead = (chatId: string) => [{ id: 'lead', name: 'Lead', coordinator: true, chatId }] as ProjectBot[];

beforeEach(async () => {
  localStorage.clear();
  endTurn();
  resetWorkerRetries();
  usePlacement.setState(readPlacement());
  useWorkerSessions.setState({ workers: {} });
  useSidebarPrefs.setState({ folded: {}, pinnedProjects: [], hiddenProjects: [], families: {} });
  useProjectSettings.getState().close();
  await installWorkers();
  local.projects = [project('p-local', 'Northwind')];
  local.chats = [chat('own', 'Own work', 'p-local', 20), chat('own-home', 'Lead', 'p-local', 60)];
  local.bots = lead('own-home');
  den.projects = [project('p-garden', 'Garden')];
  den.chats = [chat('seeds', 'Seed list', 'p-garden', 5), chat('den-home', 'Lead', 'p-garden', 60)];
  den.bots = lead('den-home');
  show();
  await screen.findByTestId('project-home-p-garden');
  await waitFor(() => expect(onScreen()).toBe('local/own'));
});
afterEach(() => {
  cleanup();
  resetHostForTesting();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const onScreen = () => screen.getByTestId('on-screen').textContent;
async function settingsOf(id: string) {
  fireEvent.click(screen.getByTestId(`project-more-${id}`));
  return screen.findByTestId(`project-settings-${id}`);
}

it('switches to the worker that has the project, says so, and opens the settings there', async () => {
  const item = await settingsOf('p-garden');
  expect(item).toHaveTextContent('Project settingsSwitches to Den first');
  expect(screen.queryByTestId('project-reveal-p-garden')).toBeNull();
  fireEvent.click(item);
  await waitFor(() => expect(onScreen()).toBe('den/den-home'));
  await waitFor(() => expect(useProjectSettings.getState().projectId).toBe('p-garden'));
});

it('opens the settings of a project that is here without leaving this worker', async () => {
  const item = await settingsOf('p-local');
  expect(item).toHaveTextContent(/^Project settings$/);
  fireEvent.click(item);
  await waitFor(() => expect(onScreen()).toBe('local/own-home'));
  expect(useProjectSettings.getState().projectId).toBe('p-local');
});

it('opens the project’s own settings when its coordinator talks in a linked project elsewhere', async () => {
  pinConversation(coordinatorSlot({ workerId: 'local', projectId: 'p-local' }), {
    workerId: 'den',
    projectId: 'p-garden',
    chatId: 'den-home',
  });
  fireEvent.click(await settingsOf('p-local'));
  await waitFor(() => expect(useProjectSettings.getState().projectId).toBe('p-local'));
  await waitFor(() => expect(onScreen()).toBe('local/own-home'));
  expect(den.changes).toEqual([]);
});

it.each(['fails to open', 'is left for another session'])('opens no settings when the project %s', async (what) => {
  const said = vi.spyOn(mfToast, 'error');
  const item = await settingsOf('p-local');
  const release = local.hold('/api/projects/p-local/bots/lead/conversation');
  fireEvent.click(item);
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(useProjectSettings.getState().projectId).toBeUndefined();
  if (what === 'fails to open') local.online = false;
  else fireEvent.click(screen.getByTestId('project-home-p-garden'));
  release();
  if (what === 'fails to open')
    await waitFor(() => expect(said).toHaveBeenCalledWith('Couldn’t open project settings', expect.anything()));
  else await waitFor(() => expect(onScreen()).toBe('den/den-home'));
  expect(useProjectSettings.getState().projectId).toBeUndefined();
});

it('says why the settings are out of reach while the worker is offline', async () => {
  act(() => den.goOffline());
  await waitFor(() => expect(useWorkerSessions.getState().workers.den?.online).toBe(false));
  const item = await settingsOf('p-garden');
  expect(item).toHaveAttribute('aria-disabled', 'true');
  expect(item).toHaveTextContent('Den is offline');
});

it('stays here and says what went wrong when the worker stops answering', async () => {
  const said = vi.spyOn(mfToast, 'error');
  const item = await settingsOf('p-garden');
  den.online = false;
  fireEvent.click(item);
  await waitFor(() => expect(said).toHaveBeenCalledWith('Couldn’t open project settings', expect.anything()));
  expect(getActiveDaemon().id).toBe('local');
  expect(useProjectSettings.getState().projectId).toBeUndefined();
});
