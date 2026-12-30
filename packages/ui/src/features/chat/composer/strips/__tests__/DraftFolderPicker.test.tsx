/** Working-folder picker in the draft strip (#636): only shown for multi-folder named projects, defaults to first. */
import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import type { DraftCfg } from '@/features/sessions/runtime/draft-config';
import type { Project } from '@qlan-ro/mainframe-types';

const { getProjectFolders, patch } = vi.hoisted(() => ({
  getProjectFolders: vi.fn(),
  patch: vi.fn(),
}));
vi.mock('@/lib/api/projects', () => ({ getProjectFolders, getProjects: vi.fn(async () => [NAMED, PATH_PROJECT]) }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
vi.mock('@/features/sessions/runtime/draft-config', async (load) => ({
  ...(await load<typeof import('@/features/sessions/runtime/draft-config')>()),
  patchDraftConfig: (...a: unknown[]) => patch(...a),
}));
vi.mock('@/lib/toast', () => ({ mfToast: { info: vi.fn(), error: vi.fn() } }));

import { useProjectsStore } from '@/store/projects';
import { draftItemsOf, useDraftContent } from '../../draft-content/draft-content-store';
import { DraftFolderPicker, folderLabel } from '../DraftFolderPicker';

const NOTE = { kind: 'code', filePath: 'a', startLine: 1, endLine: 1, lineContent: 'a', note: 'n' } as const;
const NAMED: Project = {
  id: 'nw',
  name: 'Northwind',
  path: '/src/website',
  kind: 'named',
  createdAt: '',
  lastOpenedAt: '',
};
const PATH_PROJECT: Project = {
  id: 'single',
  name: 'Single',
  path: '/src/single',
  kind: 'path',
  createdAt: '',
  lastOpenedAt: '',
};

const picker = (draft: Partial<DraftCfg> = {}, projectId = 'nw') => (
  <DraftFolderPicker localId="local-1" projectId={projectId} draft={{ projectId, adapterId: 'claude', ...draft }} />
);

beforeEach(() => {
  vi.resetAllMocks();
  useProjectsStore.setState({ projects: [NAMED, PATH_PROJECT], listed: true });
  useDraftContent.setState({ byThread: {} });
  useDraftContent.getState().add('local-1', [NOTE]);
  getProjectFolders.mockResolvedValue(['/src/website', '/src/brochures']);
});

it('stays hidden and skips fetching for path projects', () => {
  render(picker({}, PATH_PROJECT.id));
  expect(screen.queryByTestId('composer-folder-picker')).toBeNull();
  expect(getProjectFolders).not.toHaveBeenCalled();
});

it.each<[string, string[]]>([
  ['no linked folders', []],
  ['one linked folder', ['/src/website']],
])('stays hidden for a named project with %s', async (_label, folders) => {
  getProjectFolders.mockResolvedValue(folders);
  render(picker());
  await waitFor(() => expect(getProjectFolders).toHaveBeenCalledWith(31415, 'nw'));
  expect(screen.queryByTestId('composer-folder-picker')).toBeNull();
});

it('defaults to the first linked folder, selects another exact folder, and clears worktree overrides', async () => {
  render(picker({ worktreePath: '/src/website/.worktrees/old', branchName: 'feat/old' }));
  const trigger = await screen.findByTestId('composer-folder-picker');
  expect(trigger).toHaveTextContent('website');

  fireEvent.pointerDown(trigger, { button: 0 });
  const items = await screen.findAllByRole('menuitemradio');
  expect(items.map((item) => item.getAttribute('aria-checked'))).toEqual(['true', 'false']);

  fireEvent.click(screen.getByTestId('composer-folder-option-1'));
  expect(patch).toHaveBeenCalledExactlyOnceWith('local-1', {
    boundProjectPath: '/src/brochures',
    inputFolders: undefined,
    worktreePath: undefined,
    branchName: undefined,
    pendingWorktree: undefined,
  });
  expect(draftItemsOf('local-1')).toHaveLength(0);
});

it('selects no additional folder until picked, binds the shown working folder with it, and drops a promoted one', async () => {
  getProjectFolders.mockResolvedValue(['/src/website', '/src/brochures', '/src/images']);
  const { rerender } = render(picker());
  fireEvent.pointerDown(await screen.findByTestId('composer-folder-picker'), { button: 0 });
  const extras = await screen.findAllByTestId('composer-input-folder-option');
  expect(extras.map((item) => [item.dataset.folder, item.getAttribute('aria-checked')])).toEqual([
    ['/src/brochures', 'false'],
    ['/src/images', 'false'],
  ]);
  fireEvent.click(extras[1]!);
  expect(patch).toHaveBeenLastCalledWith('local-1', {
    boundProjectPath: '/src/website',
    inputFolders: ['/src/images'],
  });

  rerender(picker({ boundProjectPath: '/src/website', inputFolders: ['/src/images', '/src/brochures'] }));
  expect(screen.getByTestId('composer-folder-picker')).toHaveAccessibleName(
    'Working folder: website, 2 additional folders',
  );
  fireEvent.click(screen.getByTestId('composer-folder-option-1'));
  expect(patch).toHaveBeenLastCalledWith('local-1', expect.objectContaining({ inputFolders: ['/src/images'] }));
});

it.each([
  [
    'a new worktree',
    { pendingWorktree: { baseBranch: 'main', branchName: 'discounts' } },
    'Only website gets a worktree.',
  ],
  ['an existing worktree', { worktreePath: '/wt/old', branchName: 'old' }, 'Only website uses a worktree.'],
])('keeps %s when another folder is added, and says which folder it is for', async (_label, place, note) => {
  render(picker(place));
  fireEvent.pointerDown(await screen.findByTestId('composer-folder-picker'), { button: 0 });
  expect(await screen.findByTestId('composer-folder-worktree-note')).toHaveTextContent(
    `${note} The others are used as they are now.`,
  );
  fireEvent.click(screen.getByTestId('composer-input-folder-option'));
  fireEvent.click(screen.getByTestId('composer-folder-option-0'));
  expect(patch).toHaveBeenCalledExactlyOnceWith('local-1', {
    boundProjectPath: '/src/website',
    inputFolders: ['/src/brochures'],
  });
});

it('clears a stale selection when that folder is no longer linked', async () => {
  getProjectFolders.mockResolvedValue(['/src/website', '/src/docs']);
  render(picker({ boundProjectPath: '/src/brochures' }));
  const trigger = await screen.findByTestId('composer-folder-picker');
  expect(trigger).toHaveTextContent('website');
  expect(patch).toHaveBeenCalledWith('local-1', {
    boundProjectPath: undefined,
    inputFolders: undefined,
    worktreePath: undefined,
    branchName: undefined,
    pendingWorktree: undefined,
  });
});

it('keeps the picker and the choice when the folders cannot be read again', async () => {
  const pendingWorktree = { baseBranch: 'main', branchName: 'session-1' };
  render(picker({ boundProjectPath: '/src/brochures', pendingWorktree }));
  const trigger = await screen.findByTestId('composer-folder-picker');
  getProjectFolders.mockClear();
  getProjectFolders.mockRejectedValue(new Error('HTTP 502'));
  fireEvent.pointerDown(trigger, { button: 0 });
  await waitFor(() => expect(getProjectFolders).toHaveBeenCalled());
  await act(async () => {});
  expect(patch).not.toHaveBeenCalled();
  expect(screen.getByTestId('composer-folder-picker')).toHaveTextContent('brochures');
});

it('reads the folders again after a failed first read, without touching the choice', async () => {
  vi.useFakeTimers();
  try {
    getProjectFolders.mockRejectedValueOnce(new Error('HTTP 502'));
    render(picker({ boundProjectPath: '/src/brochures' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(screen.getByTestId('composer-folder-picker')).toHaveTextContent('brochures');
    expect(patch).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it('ignores a folder list response from the previous daemon', async () => {
  const original = getActiveDaemon();
  let resolve!: (folders: string[]) => void;
  getProjectFolders.mockReturnValueOnce(new Promise((r) => (resolve = r)));
  render(picker());
  try {
    setActiveDaemon({ ...original, id: 'other-daemon' });
    await act(async () => resolve(['/src/website', '/src/brochures']));
    expect(screen.queryByTestId('composer-folder-picker')).toBeNull();
  } finally {
    setActiveDaemon(original);
  }
});

it('disambiguates duplicate folder basenames with their parent directory', () => {
  const all = ['/work/app/web', '/work/client/web', '/work/brochures'];
  expect(folderLabel('/work/app/web', all)).toBe('app/web');
  expect(folderLabel('/work/client/web', all)).toBe('client/web');
  expect(folderLabel('/work/brochures', all)).toBe('brochures');
});
