// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DaemonTarget, GitCheckoutStatus, Project } from '@qlan-ro/mainframe-types';

const getGitCheckoutStatus = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/git', () => ({ getGitCheckoutStatus }));
const getProjectFolders = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/projects', () => ({ getProjectFolders }));
vi.mock('../../new-thread/draft-carry', () => ({
  useCarriedThread: () => true,
  isCarriedDraft: () => true,
  watchDraft: () => () => true,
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
import { clearDraftConfig, getDraftConfig, setDraftConfig } from '../../runtime/draft-config';
import { RunOnPanel } from '../RunOnPanel';
import { cancelRunOn, runOnBlocks, useRunOnStore } from '../run-on-handoff';
import { confirmWorkerBinding, forgetWorkerBinding } from '../worker-bindings';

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

  it('asks nothing about the checkout of a project that had no folder', async () => {
    seedHandoff(undefined);
    const handoff = useRunOnStore.getState().handoff!;
    const project = { ...handoff.origin.project!, folderless: true };
    useRunOnStore.setState({ handoff: { ...handoff, origin: { ...handoff.origin, project } } });
    getGitCheckoutStatus.mockResolvedValue({ isGitRepo: false, branch: null, commit: null });
    renderPanel();
    await waitFor(() => expect(runOnBlocks(THREAD)).toBe(false));
    expect(screen.getByTestId('run-on-location')).toBeTruthy();
    expect(screen.queryByTestId('run-on-accept-checkout')).toBeNull();
    expect(screen.queryByTestId('run-on-revisions')).toBeNull();
  });

  it('goes back to the project a chat was moved from without asking which one', async () => {
    const clean = { isGitRepo: true, branch: 'main', commit: SHA_A, ahead: 0, behind: 0, uncommitted: 0 };
    seedHandoff(clean);
    forgetWorkerBinding({ originWorkerId: 'local', originProjectId: 'p1', workerId: 'srv' });
    confirmWorkerBinding({ originWorkerId: 'srv', originProjectId: 'w1', workerId: 'local' }, 'p1');
    getGitCheckoutStatus.mockResolvedValue(clean);
    renderPanel();
    await waitFor(() => expect(runOnBlocks(THREAD)).toBe(false));
    expect(screen.queryByTestId('run-on-project-w1')).toBeNull();
  });

  it('reviews the project from a project worker and refuses Back once its access has ended', async () => {
    const studio: DaemonTarget = { ...SERVER, id: 'workspace:aB01', label: 'Studio', token: null };
    setDraftConfig(THREAD, { projectId: null, adapterId: 'claude' });
    useRunOnStore.setState({
      handoff: {
        workerId: 'srv',
        origin: {
          worker: studio,
          setup: { projectId: 'p1', adapterId: 'claude' },
          project: { id: 'p1', name: 'Website', path: '/w' },
        },
      },
    });

    renderPanel();

    await screen.findByTestId('run-on-project-w1');
    expect(runOnBlocks(THREAD)).toBe(true);
    expect(screen.queryByTestId('run-on-back')).toBeNull();
    expect(screen.getByTestId('run-on-no-back').textContent).toBe(
      'Your access to Studio ended when this draft left it. Open Studio again to check access.',
    );
    const switchTo = vi.fn(async () => undefined);
    cancelRunOn(switchTo);
    expect(switchTo).not.toHaveBeenCalled();
    expect(useRunOnStore.getState().handoff?.origin.worker.id).toBe(studio.id);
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

  it('asks nothing when the folders can’t be compared and nothing stays behind', async () => {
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

    expect(await screen.findByTestId('run-on-own-copy')).toHaveTextContent(
      'build-01 uses its own copy of the files. Nothing is copied from this Mac.',
    );
    expect(screen.queryByTestId('run-on-accept-checkout')).toBeNull();
    await waitFor(() => expect(runOnBlocks(THREAD)).toBe(false));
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

  it('waits for an explicit pick per additional folder and never matches one by name', async () => {
    const clean = { isGitRepo: true, branch: 'main', commit: SHA_A, ahead: 0, behind: 0, uncommitted: 0 };
    seedHandoff(clean);
    useRunOnStore.setState((s) => ({
      handoff: s.handoff && {
        ...s.handoff,
        origin: {
          ...s.handoff.origin,
          setup: { projectId: 'p1', adapterId: 'claude', inputFolders: ['/Users/j/brochures'] },
        },
      },
    }));
    getGitCheckoutStatus.mockResolvedValue(clean);
    getProjectFolders.mockResolvedValue(['/srv/web', '/srv/brochures-old', '/srv/brochures']);

    renderPanel();

    const trigger = await screen.findByTestId('run-on-input-0');
    expect(trigger.textContent).toBe('Choose a folder');
    expect(getProjectFolders).toHaveBeenCalledWith(2, 'w1');
    expect(getDraftConfig(THREAD)?.inputFolders).toBeUndefined();
    expect(runOnBlocks(THREAD)).toBe(true);

    fireEvent.pointerDown(trigger, { button: 0, pointerType: 'mouse' });
    const options = await screen.findAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['brochures-old/srv/brochures-old', 'brochures/srv/brochures']);
    act(() => fireEvent.click(options[1]!));
    expect(getDraftConfig(THREAD)?.inputFolders).toEqual(['/srv/brochures']);
    expect(runOnBlocks(THREAD)).toBe(false);

    act(() => setDraftConfig(THREAD, { projectId: 'w1', adapterId: 'claude', boundProjectPath: '/srv/brochures' }));
    expect(runOnBlocks(THREAD)).toBe(true);
  });

  it('keeps Send waiting while the folders cannot be read, or when the destination links too few', async () => {
    const clean = { isGitRepo: true, branch: 'main', commit: SHA_A, ahead: 0, behind: 0, uncommitted: 0 };
    seedHandoff(clean);
    useRunOnStore.setState((s) => ({
      handoff: s.handoff && {
        ...s.handoff,
        origin: { ...s.handoff.origin, setup: { projectId: 'p1', adapterId: 'claude', inputFolders: ['/a', '/b'] } },
      },
    }));
    getGitCheckoutStatus.mockResolvedValue(clean);
    getProjectFolders.mockRejectedValueOnce(new Error('offline'));
    const { unmount } = renderPanel();
    await screen.findByText(/^Couldn’t read the folders on .+\. Trying again…$/);
    unmount();
    getProjectFolders.mockResolvedValue(['/srv/web', '/srv/briefs']);

    renderPanel();

    expect((await screen.findByRole('alert')).textContent).toContain('links too few folders');
    expect(runOnBlocks(THREAD)).toBe(true);
  });
});
