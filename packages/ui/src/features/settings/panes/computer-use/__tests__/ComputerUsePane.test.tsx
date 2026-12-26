import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  GENERAL_DEFAULTS,
  type AlwaysAllowedApp,
  type ComputerHelperStatus,
  type ComputerState,
  type DaemonEvent,
} from '@qlan-ro/mainframe-types';
import { updateGeneralSettings } from '@/lib/api/settings';
import { daemonWs } from '@/lib/daemon/ws-client';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { useSettingsStore } from '@/store/settings';
import { ComputerUsePane } from '../ComputerUsePane';

const daemon = vi.hoisted(() => ({ host: {} as object, apps: [] as object[], remove: vi.fn(), isLocal: true }));
vi.mock('@/lib/api/computer', () => ({
  computerApi: {
    host: async () => daemon.host,
    alwaysAllowed: async () => daemon.apps,
    removeAlwaysAllowed: (id: string) => daemon.remove(id) as unknown,
  },
}));
vi.mock('@/lib/api/settings');
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => daemon.isLocal }));

const app = (entryId: string, name: string, over: Partial<AlwaysAllowedApp> = {}): AlwaysAllowedApp => ({
  ...{ entryId, name, bundleId: `com.example.${name}`, mode: 'seeAndControl', allowedAt: 1 },
  ...over,
});
const heard = new Set<(event: DaemonEvent) => void>();
const host = (state: ComputerState) => ({ supported: true, state });
const switchedOn = (enabled: boolean) =>
  useSettingsStore.setState({ general: { ...GENERAL_DEFAULTS, computerUse: { enabled } } });

/** Every button but the choice of the model. */
const buttons = () => {
  const all = screen.queryAllByRole('button');
  return all.filter((b) => b.dataset.testid !== 'computer-use-model-trigger').map((b) => b.textContent);
};

/** The desktop app on this Mac, with its helper. */
function desktopApp(first: ComputerHelperStatus) {
  const told = new Set<(status: ComputerHelperStatus) => void>();
  const shell = {
    status: async () => first,
    onStatus: async (listener: (status: ComputerHelperStatus) => void) => {
      told.add(listener);
      return () => told.delete(listener);
    },
    tryAgain: vi.fn(async () => {}),
    openSetup: vi.fn(async () => {}),
    openPermission: vi.fn(async () => {}),
  };
  setHostForTesting(Object.assign(new FakeHostBridge(), { computerHelper: shell }));
  return { ...shell, tell: (status: ComputerHelperStatus) => act(async () => told.forEach((hear) => hear(status))) };
}

afterEach(resetHostForTesting);
beforeEach(() => {
  vi.resetAllMocks();
  daemon.isLocal = true;
  heard.clear();
  daemon.apps = [];
  vi.spyOn(daemonWs, 'onEvent').mockImplementation((listener) => {
    heard.add(listener);
    return () => heard.delete(listener);
  });
  useSettingsStore.setState({ general: GENERAL_DEFAULTS });
});

it('is off until the person switches it on, and then follows the helper as it starts', async () => {
  daemon.host = host({ state: 'off' });
  render(<ComputerUsePane port={1} />);
  const toggle = await screen.findByRole('switch', { name: /^Let agents use apps/ });
  expect(toggle).not.toBeChecked();
  expect(screen.queryByTestId('computer-use-helper')).toBeNull();

  daemon.host = host({ state: 'helperMissing' });
  fireEvent.click(toggle);
  await waitFor(() => expect(toggle).toBeChecked());
  expect(updateGeneralSettings).toHaveBeenCalledWith(1, { computerUse: { enabled: true } });
  expect(screen.getByTestId('computer-use-helper')).toHaveTextContent('Starting…');

  daemon.host = host({ state: 'ready' });
  await act(async () => heard.forEach((listener) => listener({ type: 'computer.updated' })));
  expect(screen.getByTestId('computer-use-helper')).toHaveTextContent('Ready');
  expect(await screen.findByTestId('computer-use-apps-empty')).toBeInTheDocument();
});

it('goes back to off when the person says no in the helper’s panel', async () => {
  daemon.host = host({ state: 'off' });
  render(<ComputerUsePane port={1} />);
  const toggle = await screen.findByRole('switch', { name: /^Let agents use apps/ });
  daemon.host = host({ state: 'unconfirmed' });
  fireEvent.click(toggle);
  await waitFor(() => expect(toggle).toBeChecked());
  await act(async () => heard.forEach((listener) => listener({ type: 'computer.updated' })));
  expect(screen.getByTestId('computer-use-helper')).toHaveTextContent('Confirm in the panel');
  expect(screen.queryByTestId('computer-use-apps-empty')).toBeNull();

  daemon.host = host({ state: 'off' });
  await act(async () => heard.forEach((listener) => listener({ type: 'computer.updated' })));
  expect(toggle).not.toBeChecked();
  expect(screen.queryByTestId('computer-use-helper')).toBeNull();
});

it.each<[string, ComputerState, string]>([
  ['a helper that is not there', { state: 'helperMissing' }, 'Restart Mainframe'],
  ['another version', { state: 'helperIncompatible' }, 'another version'],
  ['a macOS permission', { state: 'permissionMissing', missing: ['screenRecording'] }, 'Screen recording'],
])('says what to do about %s', async (_name, state, text) => {
  switchedOn(true);
  daemon.host = host(state);
  render(<ComputerUsePane port={1} />);
  expect(await screen.findByTestId('computer-use-helper')).toHaveTextContent(text);
  expect(screen.queryByText('Control of other apps', { exact: false })).toBeNull();
});

it('removes an always allowed app, keeps it when that fails, and has no way to add one', async () => {
  switchedOn(true);
  const mine = app('a_2', 'Fieldnotes', { mode: 'seeOnly' });
  daemon.host = host({ state: 'ready' });
  daemon.apps = [app('a_1', 'Notes', { signer: 'Apple' }), mine];
  render(<ComputerUsePane port={1} />);
  daemon.remove.mockRejectedValueOnce(new Error('The helper went away'));
  fireEvent.click(await screen.findByRole('button', { name: 'Remove Notes' }));
  expect(await screen.findByText('Not saved. The helper went away')).toBeInTheDocument();

  expect(screen.getByTestId('computer-use-app-a_1')).toHaveTextContent('See and control · signed by Apple');
  expect(screen.getByTestId('computer-use-app-a_2')).toHaveTextContent('See only · this build only');

  daemon.remove.mockImplementation(async () => {
    daemon.apps = [mine];
  });
  fireEvent.click(screen.getByRole('button', { name: 'Remove Notes' }));
  await waitFor(() => expect(screen.queryByTestId('computer-use-app-a_1')).toBeNull());
  expect(daemon.remove).toHaveBeenLastCalledWith('a_1');
  expect(buttons()).toEqual(['Remove']);
});

it('explains itself in place of the switch on a worker that cannot have it', async () => {
  daemon.host = { supported: false, state: { state: 'off' } };
  render(<ComputerUsePane port={1} />);
  expect(await screen.findByTestId('computer-use-unsupported')).toBeInTheDocument();
  expect(screen.queryByRole('switch')).toBeNull();
});

it('opens the setup window and each missing permission’s page, and shows why one did not open', async () => {
  switchedOn(true);
  daemon.host = host({ state: 'permissionMissing', missing: ['screenRecording', 'accessibility', 'unknown'] });
  const shell = desktopApp('running');
  render(<ComputerUsePane port={1} />);
  fireEvent.click(await screen.findByTestId('computer-use-open-screenRecording'));
  fireEvent.click(screen.getByTestId('computer-use-open-accessibility'));
  expect(shell.openPermission.mock.calls).toEqual([['screenRecording'], ['accessibility']]);
  expect(screen.queryByTestId('computer-use-open-unknown')).toBeNull();

  shell.openSetup.mockRejectedValueOnce('The helper isn’t running.');
  fireEvent.click(screen.getByTestId('computer-use-setup'));
  expect(await screen.findByRole('alert')).toHaveTextContent('The helper isn’t running.');
});

it('offers another try once the app gave up on the helper, and follows it', async () => {
  switchedOn(true);
  daemon.host = host({ state: 'helperMissing' });
  const shell = desktopApp('failed');
  render(<ComputerUsePane port={1} />);
  fireEvent.click(await screen.findByTestId('computer-use-try-again'));
  expect(shell.tryAgain).toHaveBeenCalledOnce();

  await shell.tell('starting');
  expect(screen.getByTestId('computer-use-helper')).toHaveTextContent('Starting…');
  expect(screen.queryByTestId('computer-use-try-again')).toBeNull();
});

it('says when this copy of the app has no helper', async () => {
  switchedOn(true);
  daemon.host = host({ state: 'helperMissing' });
  desktopApp('missing');
  render(<ComputerUsePane port={1} />);
  expect(await screen.findByText(/doesn’t include it/)).toBeInTheDocument();
});

it('offers nothing to open for the helper of another Mac', async () => {
  switchedOn(true);
  daemon.isLocal = false;
  daemon.host = host({ state: 'permissionMissing', missing: ['screenRecording'] });
  desktopApp('running');
  render(<ComputerUsePane port={1} />);
  expect(await screen.findByTestId('computer-use-helper')).toHaveTextContent('On that Mac, open System Settings');
  expect(buttons()).toEqual([]);
});
