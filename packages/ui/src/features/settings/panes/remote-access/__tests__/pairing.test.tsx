/** Pairing in the Remote Access pane; only the daemon's API and socket are faked. */
import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { RemoteAccessPane } from '../RemoteAccessPane';

const api = vi.hoisted(() => ({
  getTunnelStatus: vi.fn(),
  getTunnelConfig: vi.fn(async () => ({ hasToken: false, url: null })),
  startTunnel: vi.fn(),
  stopTunnel: vi.fn(),
  getDevices: vi.fn(),
  generatePairingCode: vi.fn(),
  pairingComplete: vi.fn(),
  closePairingAddress: vi.fn(async () => {}),
}));
const ws = vi.hoisted(() => ({ emit: (_event: object) => {} }));
vi.mock('@/lib/api/remote-access', () => api);
vi.mock('@/lib/daemon/ws-client', () => ({
  daemonWs: {
    onEvent: (handler: (event: object) => void) => {
      ws.emit = handler;
      return () => {};
    },
  },
}));

const URL = 'https://made-up-words.trycloudflare.com';
const PHONE = { deviceId: 'phone', deviceName: 'Phone', createdAt: '2026-01-01' };
const READY = { running: true, url: URL, verified: true };
const OPENED = { ...READY, pairing: true };
const IDLE = { running: false, url: null, verified: false };

const has = (id: string) => screen.queryByTestId(id) !== null;
const click = (id: string) => act(async () => fireEvent.click(screen.getByTestId(id)));
async function openPane() {
  const view = render(<RemoteAccessPane port={31415} />, { wrapper: TooltipProvider });
  await act(async () => {});
  return view;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  api.getTunnelStatus.mockReset().mockResolvedValue(IDLE);
  api.startTunnel.mockReset();
  api.stopTunnel.mockReset();
  api.getDevices.mockReset().mockResolvedValue([]);
  api.generatePairingCode.mockReset();
  api.pairingComplete.mockReset().mockResolvedValue(false);
});

const tunnelIs = (event: object) => act(() => ws.emit({ type: 'tunnel:status', label: 'daemon', url: URL, ...event }));

it('opens the address and makes a code with one press, and Cancel closes it again', async () => {
  api.startTunnel.mockReturnValue(new Promise(() => {}));
  api.stopTunnel.mockResolvedValue({ saved: true });
  api.generatePairingCode.mockResolvedValue({ pairingCode: 'ABC123' });
  await openPane();
  expect(has('quick-tunnel-toggle')).toBe(false);

  await click('pairing-start');
  expect(api.startTunnel).toHaveBeenCalledExactlyOnceWith(31415, { pairing: true });
  expect(screen.getByText('Opening the address…')).toBeVisible();
  api.getTunnelStatus.mockResolvedValue(OPENED);
  tunnelIs({ state: 'ready' });
  expect(api.generatePairingCode).not.toHaveBeenCalled();
  tunnelIs({ state: 'dns_verified', dnsVerified: true });
  expect(await screen.findByText('ABC123')).toBeVisible();
  expect(screen.getByText(URL)).toBeVisible();
  expect(screen.getByTitle('Scan to pair with Mainframe')).toBeInTheDocument();
  expect(has('quick-tunnel-toggle')).toBe(false);

  api.getTunnelStatus.mockResolvedValue(IDLE);
  await click('pairing-cancel');
  expect(api.stopTunnel).toHaveBeenCalledExactlyOnceWith(31415, { pairing: true });
  expect(screen.queryByText('ABC123')).toBeNull();
  expect(screen.queryByText(URL)).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByTestId('pairing-start')).toHaveTextContent('Pair…');
});

it('takes no new press until the address of the last pairing is closed', async () => {
  let fail = (_error: Error) => {};
  let closed = (_saved: object) => {};
  api.startTunnel.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
  api.stopTunnel.mockReturnValueOnce(new Promise((resolve) => (closed = resolve)));
  await openPane();
  await click('pairing-start');
  await click('pairing-cancel');
  await act(async () => fail(new Error('stopped')));
  await click('pairing-start');
  expect(screen.getByTestId('pairing-start')).toHaveAttribute('aria-busy', 'true');
  expect(has('pairing-cancel')).toBe(false);

  await act(async () => closed({ saved: true }));
  api.startTunnel.mockReturnValue(new Promise(() => {}));
  await click('pairing-start');
  expect(api.startTunnel).toHaveBeenCalledTimes(2);
  expect(screen.getByText('Opening the address…')).toBeVisible();
});

it('closes the address it opened when the person leaves the page', async () => {
  api.startTunnel.mockReturnValue(new Promise(() => {}));
  const view = await openPane();
  await click('pairing-start');
  view.unmount();
  expect(api.closePairingAddress).toHaveBeenCalledTimes(1);
});

it('leaves a tunnel alone that already ran before pairing', async () => {
  api.getTunnelStatus.mockResolvedValue(READY);
  api.getDevices.mockResolvedValue([PHONE]);
  api.generatePairingCode.mockResolvedValue({ pairingCode: 'ABC123' });
  const view = await openPane();
  await click('pairing-start');
  expect(await screen.findByText('ABC123')).toBeVisible();
  await click('pairing-cancel');
  await click('pairing-start');
  view.unmount();
  expect(api.startTunnel).not.toHaveBeenCalled();
  expect(api.stopTunnel).not.toHaveBeenCalled();
  expect(api.closePairingAddress).not.toHaveBeenCalled();
});

it('says why the address could not be opened, and tries again', async () => {
  api.startTunnel.mockRejectedValueOnce(new Error('cloudflared is missing'));
  api.stopTunnel.mockResolvedValue({ saved: true });
  await openPane();
  await click('pairing-start');
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t open the address: cloudflared is missing');
  api.startTunnel.mockReturnValue(new Promise(() => {}));
  await click('pairing-start');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByText('Opening the address…')).toBeVisible();
});

it('says why a pairing code could not be made, and clears it on the next try', async () => {
  api.getTunnelStatus.mockResolvedValue(READY);
  api.generatePairingCode.mockRejectedValueOnce(new Error('disk full'));
  await openPane();
  await click('pairing-start');
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t make a pairing code');
  api.generatePairingCode.mockResolvedValueOnce({ pairingCode: 'ABC123' });
  await click('pairing-start');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByText('ABC123')).toBeInTheDocument();
});

it('renews the code by itself and waits for the shown one when a known phone pairs again', async () => {
  api.getTunnelStatus.mockResolvedValue(READY);
  api.getDevices.mockResolvedValue([PHONE]);
  api.generatePairingCode
    .mockResolvedValueOnce({ pairingCode: 'ABC123' })
    .mockResolvedValueOnce({ pairingCode: 'DEF456' });
  const used = new Set<string>();
  api.pairingComplete.mockImplementation(async (_, code) => used.has(code));
  await openPane();
  vi.useFakeTimers();
  try {
    await click('pairing-start');
    expect(screen.getByText('ABC123')).toBeVisible();
    await act(() => vi.advanceTimersByTimeAsync(292_000));
    expect(screen.getByText('DEF456')).toBeVisible();
    used.add('ABC123');
    await act(() => vi.advanceTimersByTimeAsync(2100));
    expect(screen.getByText('DEF456')).toBeVisible();
    api.getDevices.mockResolvedValue([{ ...PHONE, createdAt: new Date().toISOString() }]);
    used.add('DEF456');
    await act(() => vi.advanceTimersByTimeAsync(2100));
    expect(screen.getByText('Paired.')).toBeVisible();
    expect(screen.queryByText('DEF456')).toBeNull();
    expect(screen.getByText('Paired just now')).toBeVisible();
  } finally {
    vi.useRealTimers();
  }
});

it('keeps the address, with its switch, once the first phone paired', async () => {
  api.getTunnelStatus.mockResolvedValue(OPENED);
  api.generatePairingCode.mockResolvedValue({ pairingCode: 'ABC123' });
  const view = await openPane();
  vi.useFakeTimers();
  try {
    await click('pairing-start');
    api.pairingComplete.mockResolvedValue(true);
    api.getDevices.mockResolvedValue([PHONE]);
    api.getTunnelStatus.mockResolvedValue(READY);
    await act(() => vi.advanceTimersByTimeAsync(2100));
    expect(screen.getByRole('switch', { name: 'Let paired devices connect' })).toBeChecked();
    expect(screen.getByText(URL)).toBeVisible();
    view.unmount();
    expect(api.closePairingAddress).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});
