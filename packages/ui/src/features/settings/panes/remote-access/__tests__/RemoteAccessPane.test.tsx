/** The Remote Access pane over its real sections and tunnel state; only the daemon's API and socket are faked. */
import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { DaemonEvent } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';
import { applyPortTunnelEvent, resetPortTunnels } from '@/store/port-tunnels';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';
import { RemoteAccessPane } from '../RemoteAccessPane';

const api = vi.hoisted(() => ({
  getTunnelStatus: vi.fn(),
  getTunnelConfig: vi.fn(),
  startTunnel: vi.fn(),
  stopTunnel: vi.fn(),
  getDevices: vi.fn(),
  removeDevice: vi.fn(),
  generatePairingCode: vi.fn(),
  pairingComplete: vi.fn(),
}));
const stopPortTunnel = vi.hoisted(() => vi.fn(() => Promise.resolve()));
const ws = vi.hoisted(() => ({ emit: (_event: object) => {} }));
vi.mock('@/lib/api/remote-access', () => api);
vi.mock('@/lib/api/tunnel-ports', () => ({ stopPortTunnel }));
vi.mock('@/lib/daemon/ws-client', () => ({
  daemonWs: {
    onEvent: (handler: (event: object) => void) => {
      ws.emit = handler;
      return () => {};
    },
  },
}));

const URL = 'https://mainframe.example.com';
const NO_CONFIG = { hasToken: false, url: null };
const SAVED = { hasToken: true, url: URL };

const has = (id: string) => screen.queryByTestId(id) !== null;
const click = (id: string) => act(async () => fireEvent.click(screen.getByTestId(id)));
/** A fresh mount, which reads the daemon again. */
async function openPane() {
  const view = render(
    <>
      <RemoteAccessPane port={31415} />
      <ConfirmDialogHost />
    </>,
    { wrapper: TooltipProvider },
  );
  await act(async () => {});
  return view;
}
/** The saved configuration and the setup form exclude each other; a quick tunnel is offered only without the former. */
function expectSaved(saved: boolean) {
  const shown = ['named-tunnel-clear-config', 'named-tunnel-toggle', 'named-tunnel-open', 'quick-tunnel-toggle'].map(
    has,
  );
  expect(shown).toEqual([saved, saved, !saved, !saved]);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  api.getTunnelStatus.mockReset().mockResolvedValue({ running: false, url: null, verified: false });
  api.getTunnelConfig.mockReset().mockResolvedValue(NO_CONFIG);
  api.getDevices.mockResolvedValue([]);
  api.pairingComplete.mockReset().mockResolvedValue(false);
  resetPortTunnels();
});

it('tells a running tunnel from a saved one, and keeps the form to save again (#438)', async () => {
  const saveError = 'config I/O error: disk full';
  api.startTunnel.mockResolvedValueOnce({ url: URL, saved: false, saveError });
  api.startTunnel.mockResolvedValueOnce({ url: URL, saved: true });
  const view = await openPane();
  expect(screen.getByRole('switch', { name: 'Remote access' })).not.toBeChecked();
  expectSaved(false);
  await click('named-tunnel-open');
  fireEvent.change(screen.getByTestId('named-tunnel-token-input'), { target: { value: 'connector-token' } });
  fireEvent.change(screen.getByTestId('named-tunnel-url-input'), { target: { value: URL } });
  await click('named-tunnel-save');
  expect(
    screen.getByText(`The tunnel is running, but its configuration wasn’t saved: ${saveError}`),
  ).toBeInTheDocument();
  expect(screen.getByTestId('named-tunnel-token-input')).toHaveValue('connector-token');
  expectSaved(false);

  await click('named-tunnel-save');
  expectSaved(true);
  view.unmount();
  api.getTunnelConfig.mockResolvedValue(SAVED);
  await openPane();
  expectSaved(true);
});

it.each([
  ['cleared', () => Promise.resolve({ saved: true }), NO_CONFIG, null],
  ['not reached', () => Promise.reject(new Error('Network request failed')), SAVED, 'Network request failed'],
  [
    'stopped but not cleared',
    () => Promise.resolve({ saved: false, saveError: 'disk full' }),
    SAVED,
    'The tunnel stopped, but its configuration wasn’t cleared: disk full',
  ],
  ['cleared before failing', () => Promise.reject(new Error('read-only')), NO_CONFIG, 'read-only'],
])('after Clear configuration, shows what the daemon kept when it was %s', async (_name, stop, kept, message) => {
  api.getTunnelConfig.mockResolvedValueOnce(SAVED).mockResolvedValue(kept);
  api.stopTunnel.mockImplementation(stop);
  const view = await openPane();
  expectSaved(true);
  await click('named-tunnel-clear-config');
  expect(screen.getByRole('alertdialog')).toHaveAccessibleName(`Clear the configuration for ${URL}?`);
  await click('named-tunnel-clear-confirm-cancel');
  expect(api.stopTunnel).not.toHaveBeenCalled();
  await click('named-tunnel-clear-config');
  await click('named-tunnel-clear-confirm-confirm');
  expect(api.stopTunnel).toHaveBeenCalledWith(31415, { clearConfig: true });
  expect(document.querySelector('.text-fail')?.textContent ?? null).toBe(message);
  expectSaved(kept.hasToken);
  expect(screen.queryByText(URL) !== null).toBe(kept.hasToken);
  view.unmount();
  await openPane();
  expectSaved(kept.hasToken);
});

it('starts a quick tunnel and follows it through every state the daemon reports', async () => {
  const url = 'https://t.example.com';
  api.startTunnel.mockResolvedValue({ url, saved: true });
  await openPane();
  const section = screen.getByTestId('settings-remote-access-quick-tunnel-section');
  const row = () => section.querySelector('[role=status]')?.textContent || undefined;
  const status = (event: object) => {
    act(() => ws.emit({ type: 'tunnel:status', label: 'daemon', ...event }));
    return [row(), section.querySelector('.animate-spin') !== null];
  };
  expect(row()).toBeUndefined();
  expect(status({ state: 'starting' })).toEqual(['Starting tunnel…', true]);
  expect(status({ state: 'ready' })).toEqual(['Verifying DNS…', true]);
  expect(status({ state: 'ready', url })).toEqual([`Verifying DNS for ${url}…`, true]);
  expect(status({ state: 'dns_verified', url, dnsVerified: true })).toEqual([url, false]);
  expect(has('tunnel-url-copy-ready')).toBe(true);
  expect(status({ state: 'error', error: 'boom' })).toEqual(['boom', false]);
  status({ state: 'dns_verified', url, dnsVerified: false });
  expect(row()).toContain(`${url}DNS not yet propagated`);

  api.getTunnelStatus.mockResolvedValue({ running: true, url, verified: true });
  await click('tunnel-recheck-verify');
  expect(has('tunnel-url-copy-ready')).toBe(true);
  expect(status({ state: 'stopped' })).toEqual([undefined, false]);

  await click('quick-tunnel-toggle');
  expect(api.startTunnel).toHaveBeenCalledTimes(1);
  expect(has('tunnel-url-copy-ready')).toBe(true);
});

it('always shows pairing, and says why it is off until the tunnel works', async () => {
  await openPane();
  const section = () => screen.getByTestId('settings-remote-access-pairing-section');
  const button = () => screen.getByTestId('pairing-generate-code');
  const status = (event: object) => act(() => ws.emit({ type: 'tunnel:status', label: 'daemon', url: URL, ...event }));
  const expectOff = (reason: string) => {
    expect(section()).toHaveTextContent(reason);
    expect(button()).toBeDisabled();
  };
  expectOff('Start a tunnel to pair a device.');
  status({ state: 'starting' });
  expectOff('You can pair a device when the tunnel is ready.');
  status({ state: 'dns_verified', dnsVerified: false });
  expectOff('Pairing is off until the tunnel address can be reached.');
  status({ state: 'dns_verified', dnsVerified: true });
  expect(section()).toHaveTextContent('Scan the QR code or enter the address and code on your phone.');
  expect(button()).toBeEnabled();
});

it('says why a pairing code could not be made, and clears it on the next try', async () => {
  api.getTunnelStatus.mockResolvedValue({ running: true, url: URL, verified: true });
  api.generatePairingCode.mockRejectedValueOnce(new Error('disk full'));
  await openPane();
  await click('pairing-generate-code');
  expect(screen.getByRole('alert')).toHaveTextContent('Could not generate a pairing code. Try again.');
  api.generatePairingCode.mockResolvedValueOnce({ pairingCode: 'ABC123' });
  await click('pairing-generate-code');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByText('ABC123')).toBeInTheDocument();
  expect(screen.getByTitle('Scan to pair with Mainframe')).toBeInTheDocument();
  api.getDevices.mockResolvedValue([{ deviceId: 'phone', deviceName: 'Phone', createdAt: '2026-01-01' }]);
  api.pairingComplete.mockResolvedValue(true);
  expect(await screen.findByText('Paired', {}, { timeout: 4000 })).toBeVisible();
  expect(screen.queryByText('ABC123')).toBeNull();
  expect(await screen.findByText('Phone')).toBeVisible();
});

it('asks before it removes a paired device, then drops it from the list at once', async () => {
  api.getDevices.mockResolvedValue([{ deviceId: 'd1', deviceName: 'iPhone', createdAt: '2026-01-01', lastSeen: null }]);
  api.removeDevice.mockReturnValue(new Promise(() => {}));
  await openPane();
  expect(screen.getByText('iPhone')).toBeInTheDocument();
  await click('remote-access-device-remove-d1');
  expect(screen.getByRole('alertdialog')).toHaveAccessibleName('Remove iPhone?');
  await click('remote-access-device-remove-confirm-cancel');
  expect(api.removeDevice).not.toHaveBeenCalled();
  expect(screen.getByText('iPhone')).toBeInTheDocument();
  await click('remote-access-device-remove-d1');
  await click('remote-access-device-remove-confirm-confirm');
  expect(api.removeDevice).toHaveBeenCalledWith(31415, 'd1');
  expect(screen.queryByText('iPhone')).toBeNull();
});

it('puts a device back and says why when removing it fails', async () => {
  api.getDevices.mockResolvedValue([{ deviceId: 'd1', deviceName: 'iPhone', createdAt: '2026-01-01', lastSeen: null }]);
  api.removeDevice.mockRejectedValue(new Error('disk full'));
  await openPane();
  await click('remote-access-device-remove-d1');
  await click('remote-access-device-remove-confirm-confirm');
  expect(screen.getByText('iPhone')).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('Could not remove iPhone: disk full');
});

it('says devices could not be loaded, and lists them after a retry', async () => {
  let fail!: (error: Error) => void;
  api.getDevices.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
  await openPane();
  expect(screen.getByText('Loading devices…')).toBeInTheDocument();
  await act(async () => fail(new Error('offline')));
  expect(screen.getByRole('alert')).toHaveTextContent('Could not load paired devices.');
  expect(screen.queryByText('No paired devices.')).toBeNull();
  await click('remote-access-devices-retry');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByText('No paired devices.')).toBeInTheDocument();
});

it.each([
  ['status', api.getTunnelStatus, { running: false, url: null, verified: false }],
  ['configuration', api.getTunnelConfig, NO_CONFIG],
])('says the tunnel could not be loaded when its %s fails, and shows it after a retry', async (_name, read, answer) => {
  let fail!: (error: Error) => void;
  read.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
  await openPane();
  expect(screen.getByText('Loading the tunnel…')).toBeInTheDocument();
  await act(async () => fail(new Error('offline')));
  expect(screen.getByRole('alert')).toHaveTextContent('Could not load the tunnel.');
  expect(has('quick-tunnel-toggle')).toBe(false);
  expect(screen.getByText('No paired devices.')).toBeInTheDocument();
  read.mockResolvedValue(answer);
  await click('remote-access-tunnel-retry');
  expect(screen.queryByRole('alert')).toBeNull();
  expectSaved(false);
});

it('takes a tunnel event as the first answer while the status is still loading', async () => {
  api.getTunnelStatus.mockReturnValue(new Promise(() => {}));
  await openPane();
  act(() => ws.emit({ type: 'tunnel:status', label: 'daemon', state: 'starting' }));
  expect(screen.getByText('Starting tunnel…')).toBeInTheDocument();
});

it('lists the active port tunnels, and drops one only when the daemon says it stopped', async () => {
  await openPane();
  const emit = (event: object) => act(() => applyPortTunnelEvent({ type: 'tunnel:status', ...event } as DaemonEvent));
  const section = () => screen.queryByTestId('settings-remote-access-port-tunnels-section')?.textContent;
  emit({ state: 'ready', label: 'daemon', url: 'https://daemon.example' });
  emit({ state: 'ready', label: 'preview:web', url: 'https://preview.example' });
  expect(section()).toBeUndefined();

  emit({ state: 'starting', label: 'port:5173' });
  expect(section()).toBe('Active port tunnelsPort 5173Starting…');
  emit({ state: 'ready', label: 'port:5173', url: 'https://a.trycloudflare.com' });
  emit({ state: 'ready', label: 'port:8080', url: 'https://b.trycloudflare.com' });
  const both = 'Active port tunnelsPort 5173https://a.trycloudflare.comPort 8080https://b.trycloudflare.com';
  expect(section()).toBe(both);

  await click('remote-access-port-tunnel-stop-5173');
  expect(stopPortTunnel).toHaveBeenCalledExactlyOnceWith(31415, 5173);
  expect(section()).toBe(both);
  emit({ state: 'stopped', label: 'port:5173' });
  expect(section()).toBe('Active port tunnelsPort 8080https://b.trycloudflare.com');
});

it('waits for this code when pairing a known phone again', async () => {
  api.getTunnelStatus.mockResolvedValue({ running: true, url: URL, verified: true });
  const phone = { deviceId: 'phone', deviceName: 'Phone', createdAt: '2026-01-01' };
  api.getDevices.mockResolvedValue([phone]);
  api.generatePairingCode
    .mockResolvedValueOnce({ pairingCode: 'ABC123' })
    .mockResolvedValueOnce({ pairingCode: 'DEF456' });
  const used = new Set(['ABC123']);
  api.pairingComplete.mockImplementation(async (_, code) => used.has(code));
  await openPane();
  vi.useFakeTimers();
  try {
    await click('pairing-generate-code');
    await click('pairing-regenerate-code');
    api.getDevices.mockResolvedValue([phone, { ...phone, deviceId: 'other', deviceName: 'Other' }]);
    await act(() => vi.advanceTimersByTimeAsync(2100));
    expect(screen.getByText('DEF456')).toBeVisible();
    api.getDevices.mockResolvedValue([phone]);
    used.add('DEF456');
    await act(() => vi.advanceTimersByTimeAsync(2100));
    expect(screen.getByText('Paired')).toBeVisible();
    expect(screen.queryByText('DEF456')).toBeNull();
    expect(screen.getByText('Phone')).toBeVisible();
  } finally {
    vi.useRealTimers();
  }
});
