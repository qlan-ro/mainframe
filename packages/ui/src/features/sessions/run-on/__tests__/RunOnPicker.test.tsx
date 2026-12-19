// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { DaemonTarget } from '@qlan-ro/mainframe-types';

const LOCAL: DaemonTarget = {
  id: 'local',
  kind: 'local',
  label: 'This Mac',
  baseUrl: 'http://127.0.0.1:1',
  token: null,
};
const STUDIO: DaemonTarget = {
  id: 'workspace:aB01',
  kind: 'remote',
  label: 'Studio',
  baseUrl: 'https://61423031.workers.example',
  token: 'ticket-1',
};

const switchTo = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/git', () => ({
  getGitCheckoutStatus: vi.fn(async () => ({
    isGitRepo: true,
    branch: 'main',
    commit: 'a'.repeat(40),
    ahead: 0,
    behind: 0,
    uncommitted: 0,
  })),
}));
vi.mock('@/features/daemon/use-daemon-registry', () => ({
  useRemoteDaemons: () => [],
  useDaemonRegistry: () => ({ daemons: [LOCAL], activeId: STUDIO.id, switchTo }),
}));
vi.mock('../../../project-workers/use-workspaces', () => ({
  useWorkspaces: () => ({ options: [STUDIO], open: vi.fn() }),
}));

import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { DaemonPortProvider } from '../../runtime/daemon-port-context';
import { clearDraftConfig, setDraftConfig } from '../../runtime/draft-config';
import { RunOnPicker } from '../RunOnPicker';
import { useRunOnStore } from '../run-on-handoff';

const THREAD = '__LOCALID_7';

afterEach(() => {
  cleanup();
  clearDraftConfig(THREAD);
  useRunOnStore.setState({ handoff: null });
  setActiveDaemon(LOCAL);
});

it('sends a draft from a project worker to a personal worker through project and checkout review', async () => {
  setActiveDaemon(STUDIO);
  switchTo.mockImplementation(async () => setActiveDaemon(LOCAL));
  setDraftConfig(THREAD, { projectId: 'p1', adapterId: 'claude' });
  render(
    <DaemonPortProvider port={2}>
      <RunOnPicker threadId={THREAD} />
    </DaemonPortProvider>,
  );

  fireEvent.pointerDown(screen.getByTestId('composer-run-on'), { button: 0 });
  fireEvent.click(await screen.findByTestId('composer-run-on-local'));

  await waitFor(() => expect(getActiveDaemon().id).toBe(LOCAL.id));
  const handoff = useRunOnStore.getState().handoff;
  expect(handoff).toMatchObject({ workerId: LOCAL.id, origin: { project: { id: 'p1' } } });
  expect(handoff?.origin.worker).toMatchObject({ id: STUDIO.id, token: null });
});
