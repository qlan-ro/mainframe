import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  GENERAL_DEFAULTS,
  type AlwaysAllowedApp,
  type ComputerState,
  type DaemonEvent,
} from '@qlan-ro/mainframe-types';
import { updateGeneralSettings } from '@/lib/api/settings';
import { daemonWs } from '@/lib/daemon/ws-client';
import { useSettingsStore } from '@/store/settings';
import { ComputerUsePane } from '../ComputerUsePane';

const daemon = vi.hoisted(() => ({ host: {} as object, apps: [] as object[], remove: vi.fn() }));
vi.mock('@/lib/api/computer', () => ({
  computerApi: {
    host: async () => daemon.host,
    alwaysAllowed: async () => daemon.apps,
    removeAlwaysAllowed: (id: string) => daemon.remove(id) as unknown,
  },
}));
vi.mock('@/lib/api/settings');
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => true }));

const app = (entryId: string, name: string, over: Partial<AlwaysAllowedApp> = {}): AlwaysAllowedApp => ({
  ...{ entryId, name, bundleId: `com.example.${name}`, mode: 'seeAndControl', allowedAt: 1 },
  ...over,
});
const heard = new Set<(event: DaemonEvent) => void>();
const host = (state: ComputerState) => ({ supported: true, state });
const switchedOn = (enabled: boolean) =>
  useSettingsStore.setState({ general: { ...GENERAL_DEFAULTS, computerUse: { enabled } } });

beforeEach(() => {
  vi.resetAllMocks();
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
  expect(await screen.findByText('The helper went away')).toBeInTheDocument();

  expect(screen.getByTestId('computer-use-app-a_1')).toHaveTextContent('See and control · signed by Apple');
  expect(screen.getByTestId('computer-use-app-a_2')).toHaveTextContent('See only · this build only');

  daemon.remove.mockImplementation(async () => {
    daemon.apps = [mine];
  });
  fireEvent.click(screen.getByRole('button', { name: 'Remove Notes' }));
  await waitFor(() => expect(screen.queryByTestId('computer-use-app-a_1')).toBeNull());
  expect(daemon.remove).toHaveBeenLastCalledWith('a_1');
  expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Remove']);
});

it('explains itself in place of the switch on a worker that cannot have it', async () => {
  daemon.host = { supported: false, state: { state: 'off' } };
  render(<ComputerUsePane port={1} />);
  expect(await screen.findByTestId('computer-use-unsupported')).toBeInTheDocument();
  expect(screen.queryByRole('switch')).toBeNull();
});
