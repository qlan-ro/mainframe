import { act, fireEvent, render, screen } from '@testing-library/react';
import { group, options, pick } from '../../shared/select-test';
import { HistoryPane } from '../HistoryPane';
import { LinkSettings } from '../LinkSettings';
import { beforeEach, expect, it, vi } from 'vitest';
import { GENERAL_DEFAULTS, type UpdateStatus } from '@qlan-ro/mainframe-types';
import { getHost } from '@/lib/host';
import { useAppUpdate } from '@/store/app-update';
import { useSettingsStore } from '@/store/settings';
import { useTheme } from '@/store/theme';
import { useUiPrefs } from '@/store/ui-prefs';
import { GeneralPane } from '../GeneralPane';

const update = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/settings', () => ({ updateGeneralSettings: update }));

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
      <GeneralPane port={9999} />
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

it('saves the update channel', async () => {
  expect(checked('Channel')).toEqual(['Stable']);
  const option = pick('Channel', 'Pre-release (RC)');
  await act(async () => fireEvent.click(option));
  expect(update).toHaveBeenCalledExactlyOnceWith(9999, { updateChannel: 'prerelease' });
  expect(checked('Channel')).toEqual(['Pre-release (RC)']);
});

it.each<[string, UpdateStatus, UpdateStatus]>([
  ['replaces an offer', { state: 'available', version: '2.1.0-rc.1' }, { state: 'not-available' }],
  ['keeps a running download', { state: 'downloading', percent: 40 }, { state: 'downloading', percent: 40 }],
  [
    'keeps a finished download',
    { state: 'downloaded', version: '2.1.0-rc.1' },
    { state: 'downloaded', version: '2.1.0-rc.1' },
  ],
])('%s of the old channel once the new one is saved', async (_name, before, after) => {
  const check = vi.spyOn(getHost().updates, 'check').mockImplementation(async () => {
    const status: UpdateStatus = { state: 'not-available' };
    useAppUpdate.setState({ status });
    return status;
  });
  act(() => useSettingsStore.getState().patchGeneral({ updateChannel: 'prerelease' }));
  useAppUpdate.setState({ status: before });
  const save = holdSave();
  fireEvent.click(pick('Channel', 'Stable'));
  expect(useAppUpdate.getState().status).toEqual(before);
  await save.accept();
  expect(useAppUpdate.getState().status).toEqual(after);
  check.mockRestore();
});

it('keeps the old update channel and says why when saving a new one fails', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const save = holdSave();
  fireEvent.click(pick('Channel', 'Pre-release (RC)'));
  await save.fail('Save unavailable');
  expect(checked('Channel')).toEqual(['Stable']);
  expect(screen.getByRole('alert')).toHaveTextContent('Still Stable. Save unavailable');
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
  const toggle = screen.getByRole('switch', { name: 'Compact idle chats' });
  expect(toggle).not.toBeChecked();
  expect(toggle).toHaveAccessibleDescription(
    "Summarize long idle chats before the provider's prompt cache expires, so returning is cheaper.",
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

const RELEASE = 'Free memory of idle chats';

it.each([
  ['30 min', 30],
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
  expect(group(RELEASE)).toHaveAccessibleDescription(
    "After this long unopened and unused, a chat's display data leaves memory. It is rebuilt when you return.",
  );
  expect(options(RELEASE).map((item) => item.textContent)).toEqual(['5 min', '10 min', '30 min', '1 hour', 'Never']);
  fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
  expect(checked(RELEASE)).toEqual(['10 min']);

  act(() => useSettingsStore.getState().patchGeneral({ historyRelease: { idleMinutes: 15 } }));
  expect(checked(RELEASE)).toEqual(['15 min']);
  const save = holdSave();
  fireEvent.click(pick(RELEASE, '1 hour'));
  await save.fail('Save unavailable');
  expect(checked(RELEASE)).toEqual(['15 min']);
  expect(screen.getByRole('alert')).toHaveTextContent('Save unavailable');
});
