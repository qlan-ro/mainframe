// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DaemonTarget, GitCheckoutStatus, Project } from '@qlan-ro/mainframe-types';

const getGitCheckoutStatus = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/git', () => ({ getGitCheckoutStatus }));
vi.mock('../../new-thread/draft-carry', () => ({
  holdDraftOpen: vi.fn(),
  useCarriedThread: () => true,
  isCarriedDraft: () => true,
  returnToDaemonDraft: vi.fn(),
}));
vi.mock('../../new-thread/use-select-draft-project', () => ({
  useSelectDraftProject: () => vi.fn(),
}));
vi.mock('../../use-projects', () => ({
  useProjects: () => ({
    listed: true,
    projects: [{ id: 'w1', name: 'website', path: '/srv/web' } as Project],
  }),
}));

import { ActiveDaemonProvider } from '@/features/daemon/active-daemon-context';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { DaemonPortProvider } from '../../runtime/daemon-port-context';
import { clearDraftConfig, setDraftConfig } from '../../runtime/draft-config';
import { RunOnPanel } from '../RunOnPanel';
import { useRunOnStore } from '../run-on-handoff';
import { confirmWorkerBinding } from '../worker-bindings';

const LOCAL: DaemonTarget = {
  id: 'local',
  kind: 'local',
  label: 'This Mac',
  baseUrl: 'http://127.0.0.1:1',
  token: null,
};
const SERVER: DaemonTarget = { ...LOCAL, id: 'srv', kind: 'remote', label: 'build-01', baseUrl: 'http://127.0.0.1:2' };
const THREAD = '__LOCALID_1';
const SHA_A = '1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const SHA_B = '2222222bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

function seedHandoff(originCheckout: GitCheckoutStatus | undefined) {
  confirmWorkerBinding({ originWorkerId: 'local', originProjectId: 'p1', workerId: 'srv' }, 'w1');
  setDraftConfig(THREAD, { projectId: 'w1', adapterId: 'claude' });
  useRunOnStore.setState({
    handoff: {
      workerId: 'srv',
      origin: {
        worker: LOCAL,
        setup: { projectId: 'p1', adapterId: 'claude', worktreePath: '/src/web/.worktrees/feat' },
        project: { id: 'p1', name: 'Website', path: '/src/web', checkout: originCheckout },
      },
    },
  });
}

function renderPanel() {
  return render(
    <DaemonPortProvider port={2}>
      <ActiveDaemonProvider initialTarget={SERVER}>
        <RunOnPanel threadId={THREAD} />
      </ActiveDaemonProvider>
    </DaemonPortProvider>,
  );
}

describe('RunOnPanel', () => {
  beforeEach(() => {
    localStorage.clear();
    getGitCheckoutStatus.mockReset();
    setActiveDaemon(SERVER);
  });
  afterEach(() => {
    cleanup();
    clearDraftConfig(THREAD);
    useRunOnStore.setState({ handoff: null });
    setActiveDaemon(LOCAL);
  });

  it('shows source and destination commit ids on same-branch commit mismatch without sending local paths', async () => {
    seedHandoff({ isGitRepo: true, branch: 'main', commit: SHA_A, ahead: 0, behind: 0, uncommitted: 0 });
    getGitCheckoutStatus.mockResolvedValue({
      isGitRepo: true,
      branch: 'main',
      commit: SHA_B,
      ahead: 0,
      behind: 0,
      uncommitted: 0,
    });

    renderPanel();

    await waitFor(() => expect(screen.getByTestId('run-on-revision-status').textContent).toBe('Commit mismatch'));
    expect(getGitCheckoutStatus).toHaveBeenCalledExactlyOnceWith(2, 'w1', undefined);
    expect(screen.getByTestId('run-on-origin-revision').textContent).toContain('1111111');
    expect(screen.getByTestId('run-on-worker-revision').textContent).toContain('2222222');
    expect(screen.getByTestId('run-on-differences').textContent).toContain(
      'This Mac is at 1111111; build-01 is at 2222222.',
    );

    act(() => {
      fireEvent.click(screen.getByTestId('run-on-accept-checkout'));
    });
    expect(useRunOnStore.getState().handoff?.acceptedProjectId).toBe('w1');
  });

  it('shows uncommitted status when commits match but origin has dirty files', async () => {
    seedHandoff({ isGitRepo: true, branch: 'main', commit: SHA_A, ahead: 0, behind: 0, uncommitted: 2 });
    getGitCheckoutStatus.mockResolvedValue({
      isGitRepo: true,
      branch: 'main',
      commit: SHA_A,
      ahead: 0,
      behind: 0,
      uncommitted: 0,
    });

    renderPanel();

    await waitFor(() =>
      expect(screen.getByTestId('run-on-revision-status').textContent).toBe('Same commit · uncommitted changes'),
    );
    expect(screen.getByTestId('run-on-origin-revision').textContent).toContain('1111111');
    expect(screen.getByTestId('run-on-origin-revision').textContent).toContain('2 uncommitted');
    expect(screen.getByTestId('run-on-accept-checkout')).toBeTruthy();
  });

  it('shows unavailable status when worker folder is not a git repo', async () => {
    seedHandoff({ isGitRepo: true, branch: 'main', commit: SHA_A, ahead: 0, behind: 0, uncommitted: 0 });
    getGitCheckoutStatus.mockResolvedValue({
      isGitRepo: false,
      branch: null,
      commit: null,
      ahead: 0,
      behind: 0,
      uncommitted: 0,
    });

    renderPanel();

    await waitFor(() => expect(screen.getByTestId('run-on-revision-status').textContent).toBe('Revision unavailable'));
    expect(screen.getByTestId('run-on-worker-revision').textContent).toContain('not a Git repo');
    expect(screen.getByTestId('run-on-worker-revision').textContent).toContain('unavailable');
  });

  it('reads the destination draft folder on the worker and requires fresh confirmation if it changes', async () => {
    seedHandoff({ isGitRepo: true, branch: 'layout-print', commit: SHA_A, ahead: 0, behind: 0, uncommitted: 0 });
    setDraftConfig(THREAD, { projectId: 'w1', adapterId: 'claude', boundProjectPath: '/srv/layout-site' });
    getGitCheckoutStatus.mockImplementation((_port: number, _id: string, opts?: { folder?: string }) =>
      Promise.resolve(
        opts?.folder === '/srv/layout-print'
          ? { isGitRepo: true, branch: 'layout-print', commit: SHA_B, ahead: 0, behind: 0, uncommitted: 0 }
          : { isGitRepo: true, branch: 'layout-site', commit: SHA_A, ahead: 0, behind: 0, uncommitted: 0 },
      ),
    );

    renderPanel();

    await waitFor(() => expect(screen.getByTestId('run-on-location').textContent).toContain('/srv/layout-site'));
    expect(getGitCheckoutStatus).toHaveBeenLastCalledWith(2, 'w1', { folder: '/srv/layout-site' });

    act(() => {
      fireEvent.click(screen.getByTestId('run-on-accept-checkout'));
    });
    expect(screen.queryByTestId('run-on-accept-checkout')).toBeNull();

    act(() => {
      setDraftConfig(THREAD, { projectId: 'w1', adapterId: 'claude', boundProjectPath: '/srv/layout-print' });
    });
    await waitFor(() => expect(screen.getByTestId('run-on-location').textContent).toContain('/srv/layout-print'));
    expect(getGitCheckoutStatus).toHaveBeenLastCalledWith(2, 'w1', { folder: '/srv/layout-print' });
    expect(screen.getByTestId('run-on-accept-checkout')).toBeTruthy();
  });
});
