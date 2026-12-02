/**
 * Named tunnel save and clear outcomes (#438 criterion 7), through the real
 * Remote Access pane with the daemon API mocked. Running and saved are
 * separate: a tunnel that starts while its config write fails keeps the form
 * retryable, and a clear that fails keeps the saved config on screen. Each
 * case reopens Settings (a fresh mount reading the daemon's config again) and
 * checks the final state there.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { RemoteAccessPane } from '../RemoteAccessPane';

const getTunnelStatus = vi.fn();
const getTunnelConfig = vi.fn();
const startTunnel = vi.fn();
const stopTunnel = vi.fn();

vi.mock('../../../../../lib/daemon/ws-client', () => ({ daemonWs: { onEvent: () => () => {} } }));
vi.mock('../../../../../lib/api/remote-access', () => ({
  getTunnelStatus: (...a: unknown[]) => getTunnelStatus(...a),
  getTunnelConfig: (...a: unknown[]) => getTunnelConfig(...a),
  startTunnel: (...a: unknown[]) => startTunnel(...a),
  stopTunnel: (...a: unknown[]) => stopTunnel(...a),
  getDevices: () => Promise.resolve([]),
  removeDevice: vi.fn(),
  generatePairingCode: vi.fn(),
}));
vi.mock('@/lib/api/tunnel-ports', () => ({ stopPortTunnel: vi.fn() }));

const SAVED_URL = 'https://mainframe.example.com';

async function openSettings() {
  const view = render(<RemoteAccessPane port={31415} />);
  await act(async () => {});
  return view;
}

async function saveAndStart() {
  fireEvent.change(screen.getByTestId('named-tunnel-token-input'), { target: { value: 'connector-token' } });
  fireEvent.change(screen.getByTestId('named-tunnel-url-input'), { target: { value: SAVED_URL } });
  await act(async () => {
    fireEvent.click(screen.getByTestId('named-tunnel-save'));
  });
}

beforeEach(() => {
  getTunnelStatus.mockResolvedValue({ running: false, url: null, verified: false });
});
afterEach(() => vi.clearAllMocks());

describe('Save & Start', () => {
  it('distinguishes running from saved and keeps the form retryable', async () => {
    getTunnelConfig.mockResolvedValue({ hasToken: false, url: null });
    startTunnel.mockResolvedValue({ url: SAVED_URL, saved: false, saveError: 'config I/O error: disk full' });
    getTunnelStatus.mockResolvedValueOnce({ running: false, url: null, verified: false });
    getTunnelStatus.mockResolvedValue({ running: true, url: SAVED_URL, verified: true });
    const view = await openSettings();

    await saveAndStart();

    expect(
      screen.getByText('The tunnel is running, but its configuration wasn’t saved: config I/O error: disk full'),
    ).toBeInTheDocument();
    // Still the setup form, token kept, Save & Start ready to press again.
    expect(screen.getByTestId('named-tunnel-token-input')).toHaveValue('connector-token');
    expect(screen.getByTestId('named-tunnel-save')).toBeEnabled();
    expect(screen.queryByTestId('named-tunnel-clear-config')).toBeNull();

    // Reopening Settings shows what the daemon kept: no saved configuration.
    view.unmount();
    await openSettings();
    expect(screen.getByTestId('named-tunnel-save')).toBeInTheDocument();
    expect(screen.queryByTestId('named-tunnel-clear-config')).toBeNull();
  });

  it('shows the saved configuration only when the daemon saved it', async () => {
    getTunnelConfig.mockResolvedValue({ hasToken: false, url: null });
    startTunnel.mockResolvedValue({ url: SAVED_URL, saved: true });
    const view = await openSettings();

    await saveAndStart();

    expect(screen.getByTestId('named-tunnel-clear-config')).toBeInTheDocument();
    view.unmount();
    getTunnelConfig.mockResolvedValue({ hasToken: true, url: SAVED_URL });
    await openSettings();
    expect(screen.getByTestId('named-tunnel-clear-config')).toBeInTheDocument();
  });
});

describe('Clear Configuration', () => {
  beforeEach(() => {
    getTunnelConfig.mockResolvedValue({ hasToken: true, url: SAVED_URL });
  });

  it.each([
    [
      'storage',
      'The tunnel stopped, but its saved configuration could not be cleared and was kept, so the tunnel will start again with the daemon: config I/O error: read-only',
    ],
    ['transport', 'Network request failed'],
  ])('keeps the displayed config and shows a %s failure', async (_kind, message) => {
    stopTunnel.mockRejectedValue(new Error(message));
    const view = await openSettings();

    await act(async () => {
      fireEvent.click(screen.getByTestId('named-tunnel-clear-config'));
    });

    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.getByText(SAVED_URL)).toBeInTheDocument();
    expect(screen.getByTestId('named-tunnel-clear-config')).toBeInTheDocument();

    // Reopening Settings still shows the configuration the daemon kept.
    view.unmount();
    await openSettings();
    expect(screen.getByTestId('named-tunnel-clear-config')).toBeInTheDocument();
  });

  it('keeps the config the daemon still holds when a clear reports it was not saved', async () => {
    // A clear whose write failed on a daemon that still answers 200: the
    // client must not show the config as cleared.
    stopTunnel.mockResolvedValue({ saved: false, saveError: 'config I/O error: disk full' });
    const view = await openSettings();

    await act(async () => {
      fireEvent.click(screen.getByTestId('named-tunnel-clear-config'));
    });

    expect(
      screen.getByText('The tunnel stopped, but its configuration wasn’t cleared: config I/O error: disk full'),
    ).toBeInTheDocument();
    expect(screen.getByText(SAVED_URL)).toBeInTheDocument();
    expect(screen.getByTestId('named-tunnel-clear-config')).toBeInTheDocument();
    // What is shown was read back from the daemon after the failure.
    expect(getTunnelConfig).toHaveBeenCalledTimes(2);

    view.unmount();
    await openSettings();
    expect(screen.getByTestId('named-tunnel-clear-config')).toBeInTheDocument();
  });

  it('shows what the daemon kept after a failed clear, even if part of it was cleared', async () => {
    stopTunnel.mockRejectedValue(new Error('Network request failed'));
    getTunnelConfig.mockResolvedValueOnce({ hasToken: true, url: SAVED_URL });
    getTunnelConfig.mockResolvedValue({ hasToken: false, url: null });
    await openSettings();

    await act(async () => {
      fireEvent.click(screen.getByTestId('named-tunnel-clear-config'));
    });

    expect(screen.getByText('Network request failed')).toBeInTheDocument();
    expect(screen.queryByTestId('named-tunnel-clear-config')).toBeNull();
    expect(screen.getByTestId('named-tunnel-save')).toBeInTheDocument();
  });

  it('removes the config once the daemon cleared it', async () => {
    stopTunnel.mockResolvedValue({ saved: true });
    await openSettings();

    await act(async () => {
      fireEvent.click(screen.getByTestId('named-tunnel-clear-config'));
    });

    expect(stopTunnel).toHaveBeenCalledWith(31415, { clearConfig: true });
    expect(screen.queryByTestId('named-tunnel-clear-config')).toBeNull();
    expect(screen.getByTestId('named-tunnel-save')).toBeInTheDocument();
  });
});
