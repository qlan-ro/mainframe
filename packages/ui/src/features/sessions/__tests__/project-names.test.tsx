/** A project matched to one with another name on another worker is called the same on both. */
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { resetHostForTesting } from '@/lib/host';
import { useProjectsStore } from '@/store/projects';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { confirmWorkerBinding, forgetWorkerBinding } from '../run-on/worker-bindings';
import { useWorkerSessions } from '../runtime/worker-sessions';
import { chat, installWorkers, project, show, shown, workers } from './workers-fixture';

const { local, studio } = workers;
const match = { originWorkerId: 'local', originProjectId: 'p-local', workerId: 'studio' };

beforeEach(async () => {
  localStorage.clear();
  useWorkerSessions.setState({ workers: {} });
  useSidebarPrefs.setState({ folded: { 'p-local': false }, pinnedProjects: [], hiddenProjects: [], families: {} });
  await installWorkers();
  local.projects = [project('p-local', 'Storefront')];
  local.chats = [chat('own', 'Own work', 'p-local', 20)];
  studio.projects = [project('p-studio', 'docs')];
  studio.chats = [chat('c1', 'Studio landing page', 'p-studio', 10)];
});
afterEach(() => {
  cleanup();
  resetHostForTesting();
  vi.unstubAllGlobals();
});

const names = () => useProjectsStore.getState().projects.map(({ name }) => name);

it('keeps the project’s name on the other worker from the first list on, and gives it back when unmatched', async () => {
  confirmWorkerBinding(match, 'p-studio');
  show();
  await screen.findByTestId('worker-session-studio-c1');
  await waitFor(() => expect(useWorkerSessions.getState().workers).toHaveProperty('local'));
  const seen = new Set<string>();
  const stop = useProjectsStore.subscribe(({ projects }) => projects.forEach(({ name }) => seen.add(name)));
  const target = { id: 'studio', kind: 'remote', label: 'Studio', baseUrl: studio.baseUrl, token: 'studio-token' };
  await act(() => shown.switchTo(target as never));
  await waitFor(() => expect(getActiveDaemon().id).toBe('studio'));
  await waitFor(() => expect(useProjectsStore.getState().projects[0]?.id).toBe('p-studio'));
  stop();
  expect([...seen]).toEqual(['Storefront']);
  expect(screen.getByTestId('project-home-p-studio')).toHaveTextContent('Storefront');

  act(() => forgetWorkerBinding(match));
  await waitFor(() => expect(names()).toEqual(['docs']));
});
