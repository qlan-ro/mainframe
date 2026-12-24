/** Who the first-run tour opens for: a person with a project and no session anywhere. */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Project } from '@qlan-ro/mainframe-types';
import { useProjectsStore } from '@/store/projects';
import { useTutorialStore } from '@/store/tutorial';
import { DaemonPortProvider } from '../../sessions/runtime/daemon-port-context';
import { recordWorker, useWorkerSessions } from '../../sessions/runtime/worker-sessions';
import type { SessionItem } from '../../sessions/view-model/chat-to-thread-custom';
import { useFirstRunTour } from '../use-first-run-tour';

const session = (id: string) => ({ id, remoteId: id, status: 'regular', title: id, custom: { projectId: 'p' } });
let threadItems: ReturnType<typeof session>[] = [];
const aui = { threads: { getState: () => ({ threadItems }) } };
vi.mock('@assistant-ui/react', () => ({ useAui: () => aui }));

const on = (workerId: string, items: SessionItem[]) =>
  recordWorker(workerId, { items, projects: [], bots: {}, unread: [] });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', () => new Promise(() => {}));
  threadItems = [];
  useWorkerSessions.setState({ workers: {} });
  useTutorialStore.setState({ completed: false, step: 0 });
  useProjectsStore.setState({ projects: [{ id: 'p', name: 'Docs', path: '/docs' } as Project], listed: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each<[string, boolean, () => void]>([
  ['a new person with a project', true, () => {}],
  ['a person with sessions here', false, () => (threadItems = [session('s1')])],
  ['a person whose sessions are on another worker', false, () => on('studio', [session('s2') as never])],
  ['a person who only opened an empty worker before', true, () => on('studio', [])],
])('for %s opens: %s', (_who, opens, arrange) => {
  arrange();
  const { result } = renderHook(() => useFirstRunTour(), {
    wrapper: ({ children }) => <DaemonPortProvider port={0}>{children}</DaemonPortProvider>,
  });
  expect(result.current).toBe(false);
  act(() => void vi.advanceTimersByTime(2000));
  expect(result.current).toBe(opens);
});
