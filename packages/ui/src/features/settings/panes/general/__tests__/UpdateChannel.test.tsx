import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GENERAL_DEFAULTS, type UpdateChannel, type UpdateStatus } from '@qlan-ro/mainframe-types';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { getHost, resetHostForTesting, setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { useAppUpdate } from '@/store/app-update';
import { group, pick } from '../../shared/select-test';
import { GeneralPane } from '../GeneralPane';

const LOCAL = 'http://127.0.0.1:31415';
const REMOTE = 'https://studio.example';
const daemon = (id: string, baseUrl: string) =>
  setActiveDaemon({ id, kind: id === 'local' ? 'local' : 'remote', label: id, baseUrl, token: null });

/** Each worker keeps a channel of its own, as two daemons do. */
let saved: Record<string, UpdateChannel>;
let refuse: Record<string, boolean>;

beforeEach(() => {
  saved = { [LOCAL]: 'stable', [REMOTE]: 'stable' };
  refuse = {};
  setHostForTesting(new FakeHostBridge({ daemon: { port: 31415 } }));
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const { origin } = new URL(url);
    const method = init.method ?? 'GET';
    if (refuse[method]) return Response.json({ success: false, error: 'Save unavailable' }, { status: 500 });
    if (method === 'PUT')
      saved[origin] = (JSON.parse(String(init.body)) as { updateChannel: UpdateChannel }).updateChannel;
    return Response.json({ success: true, data: { ...GENERAL_DEFAULTS, updateChannel: saved[origin] } });
  });
});
afterEach(() => {
  daemon('local', LOCAL);
  resetHostForTesting();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const channel = () => group('Channel').textContent;
const show = () => act(async () => void render(<GeneralPane />));
const choose = async (label: string) => {
  const option = pick('Channel', label);
  await act(async () => fireEvent.click(option));
};

it('reads and saves the channel of this computer while another worker is active', async () => {
  saved = { [LOCAL]: 'prerelease', [REMOTE]: 'stable' };
  daemon('remote', REMOTE);
  await show();
  expect(channel()).toBe('Pre-release (RC)');
  await choose('Stable');
  expect(channel()).toBe('Stable');
  expect(saved).toEqual({ [LOCAL]: 'stable', [REMOTE]: 'stable' });
});

it('says so when the channel can’t be read, until a retry reads it', async () => {
  refuse.GET = true;
  await show();
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t read the update channel');
  refuse.GET = false;
  await act(async () => fireEvent.click(screen.getByTestId('settings-updates-channel-retry')));
  expect(channel()).toBe('Stable');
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
  vi.spyOn(getHost().updates, 'check').mockImplementation(async () => {
    const status: UpdateStatus = { state: 'not-available' };
    useAppUpdate.setState({ status });
    return status;
  });
  saved[LOCAL] = 'prerelease';
  await show();
  useAppUpdate.setState({ status: before });
  await choose('Stable');
  expect(saved[LOCAL]).toBe('stable');
  expect(useAppUpdate.getState().status).toEqual(after);
});

it('keeps the old update channel and says why when saving a new one fails', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  await show();
  refuse.PUT = true;
  await choose('Pre-release (RC)');
  expect(channel()).toBe('Stable');
  expect(screen.getByRole('alert')).toHaveTextContent('Not saved, still “Stable”. Save unavailable');
});
