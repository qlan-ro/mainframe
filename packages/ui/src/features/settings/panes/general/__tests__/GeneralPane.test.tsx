import { act, fireEvent, render, screen } from '@testing-library/react';
import { group, options, pick } from '../../shared/select-test';
import { HistoryPane } from '../HistoryPane';
import { LinkSettings } from '../LinkSettings';
import { beforeEach, expect, it, vi } from 'vitest';
import { GENERAL_DEFAULTS } from '@qlan-ro/mainframe-types';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useSettingsStore } from '@/store/settings';
import { useTheme } from '@/store/theme';
import { useUiPrefs } from '@/store/ui-prefs';
import { GeneralPane } from '../GeneralPane';

const update = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/settings', () => ({ updateGeneralSettings: update }));

vi.mock('@/lib/api/disk', () => ({
  readClaudeChats: async () => ({ keepDays: 30, bytes: null }),
  readWorktreeSpace: async () => ({ measuring: false, worktrees: [] }),
}));
vi.mock('@/lib/api/update-channel', () => ({ getUpdateChannel: async () => 'stable' }));

/** Holds the next save until the test settles it. */
function holdSave() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  update.mockReturnValueOnce(new Promise<void>((yes, no) => ([resolve, reject] = [yes, no])));
  return { accept: () => act(async () => resolve()), fail: (why: string) => act(async () => reject(new Error(why))) };
}

const general = () => useSettingsStore.getState().general;
const checked = (name: string) => [group(name).textContent];
beforeEach(() => {
  useSettingsStore.getState().loadGeneral(structuredClone(GENERAL_DEFAULTS));
  useUiPrefs.setState(useUiPrefs.getInitialState(), true);
  useTheme.setState({ mode: 'light', resolvedMode: 'light', uiScale: 'normal' });
  update.mockReset().mockResolvedValue(undefined);
  render(
    <>
      <GeneralPane />
      <LinkSettings />
      <HistoryPane port={9999} />
    </>,
  );
});

it('gives every General choice a line of help', () => {
  for (const choice of [...screen.getAllByRole('combobox'), screen.getByTestId('idle-compaction-enabled')]) {
    expect(choice).toHaveAccessibleDescription(/\w+ .*\.$/);
  }
});

it.each([
  ['Mode', 'Light', 'Dark', () => useTheme.getState().mode, 'dark'],
  ['UI size', 'Normal', 'Large', () => useTheme.getState().uiScale, 'large'],
  ['Chat text', 'Normal', 'Large', () => localStorage.getItem('mf-chat-text'), 'large'],
  ['Open links in', 'Workspace', 'Browser', () => useUiPrefs.getState().openLinksIn, 'browser'],
])('moves %s from %s to %s by click or keyboard, on this device only', async (name, from, to, read, saved) => {
  expect(checked(name)).toEqual([from]);
  fireEvent.click(pick(name, to));
  expect(read()).toBe(saved);
  expect(checked(name)).toEqual([to]);
  fireEvent.click(pick(name, from));
  expect(checked(name)).toEqual([from]);
  expect(update).not.toHaveBeenCalled();
});

it('saves a changed worktree directory without undoing a toggle saved meanwhile', async () => {
  const directory = holdSave();
  expect(screen.queryByTestId('settings-worktree-dir-save')).toBeNull();
  fireEvent.change(screen.getByTestId('settings-worktree-dir-input'), { target: { value: 'other' } });
  fireEvent.click(screen.getByTestId('settings-worktree-dir-save'));
  expect(update).toHaveBeenCalledExactlyOnceWith(9999, { worktreeDir: 'other' });
  await act(async () => fireEvent.click(screen.getByTestId('idle-compaction-enabled')));
  expect(general().idleCompaction.enabled).toBe(true);
  await directory.accept();
  expect(general()).toMatchObject({ idleCompaction: { enabled: true }, worktreeDir: 'other' });
});

it('turns idle compaction on once the daemon accepts it, rolling back a failure and keeping concurrent changes', async () => {
  const toggle = screen.getByRole('switch', { name: 'Compact idle sessions' });
  expect(toggle).not.toBeChecked();
  expect(toggle).toHaveAccessibleDescription(
    'Summarizes a long session before its cache expires, so returning costs less.',
  );

  const refused = holdSave();
  fireEvent.click(toggle);
  expect(toggle).toBeDisabled();
  expect(toggle).toBeChecked();
  expect(general().idleCompaction.enabled).toBe(false);
  fireEvent.click(toggle);
  expect(update).toHaveBeenCalledExactlyOnceWith(9999, { idleCompaction: { enabled: true } });
  act(() => useSettingsStore.getState().patchGeneral({ updateChannel: 'prerelease' }));
  await refused.fail('Save unavailable');
  expect(toggle).toBeEnabled();
  expect(toggle).not.toBeChecked();
  expect(screen.getByRole('alert')).toHaveTextContent('Save unavailable');

  const accepted = holdSave();
  fireEvent.click(toggle);
  act(() => useSettingsStore.getState().patchGeneral({ notifications: { other: { plugin: false } } }));
  await accepted.accept();
  expect(toggle).toBeEnabled();
  expect(toggle).toBeChecked();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(general()).toMatchObject({
    idleCompaction: { enabled: true },
    updateChannel: 'prerelease',
    notifications: { other: { plugin: false } },
  });
});

const RELEASE = 'Free memory of idle sessions';

it.each([
  ['After 30 min', 30],
  ['Never', null],
])('frees idle chats after %s once the daemon accepts it', async (option, idleMinutes) => {
  const save = holdSave();
  fireEvent.click(pick(RELEASE, option));
  expect(update).toHaveBeenCalledExactlyOnceWith(9999, { historyRelease: { idleMinutes } });
  expect(checked(RELEASE)).toEqual([option]);
  expect(group(RELEASE)).toBeDisabled();
  expect(general().historyRelease.idleMinutes).toBe(10);
  await save.accept();
  expect(general().historyRelease.idleMinutes).toBe(idleMinutes);
  expect(checked(RELEASE)).toEqual([option]);
  expect(group(RELEASE)).toBeEnabled();
});

it('offers the idle times, adds a stored one it does not offer, and returns to it when a save fails', async () => {
  expect(group(RELEASE)).toHaveAccessibleDescription('After this long unused. Reloads when you return.');
  expect(options(RELEASE).map((item) => item.textContent)).toEqual([
    'After 5 min',
    'After 10 min',
    'After 30 min',
    'After 1 hour',
    'NeverSessions you have opened stay in memory.',
  ]);
  fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
  expect(checked(RELEASE)).toEqual(['After 10 min']);

  act(() => useSettingsStore.getState().patchGeneral({ historyRelease: { idleMinutes: 15 } }));
  expect(checked(RELEASE)).toEqual(['After 15 min']);
  const save = holdSave();
  fireEvent.click(pick(RELEASE, 'After 1 hour'));
  await save.fail('Save unavailable');
  expect(checked(RELEASE)).toEqual(['After 15 min']);
  expect(screen.getByRole('alert')).toHaveTextContent('Save unavailable');
});

it.each<[string, () => void]>([
  ['idle compaction', () => fireEvent.click(screen.getByTestId('idle-compaction-enabled'))],
  ['the idle time', () => fireEvent.click(pick(RELEASE, 'Never'))],
  [
    'the worktree directory',
    () => {
      fireEvent.change(screen.getByTestId('settings-worktree-dir-input'), { target: { value: 'other' } });
      fireEvent.click(screen.getByTestId('settings-worktree-dir-save'));
    },
  ],
])('leaves the next worker’s values alone when the last one answers late about %s', async (_name, change) => {
  const local = getActiveDaemon();
  const save = holdSave();
  change();
  const next = structuredClone(GENERAL_DEFAULTS);
  try {
    act(() => {
      setActiveDaemon({ ...local, id: 'next' });
      useSettingsStore.getState().loadGeneral(next);
    });
    await save.accept();
    expect(update).toHaveBeenCalledOnce();
    expect(general()).toEqual(GENERAL_DEFAULTS);
  } finally {
    setActiveDaemon(local);
  }
});
