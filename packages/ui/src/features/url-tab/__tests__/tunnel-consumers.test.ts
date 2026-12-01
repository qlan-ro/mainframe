/**
 * tunnel-consumers — what leaving a port tells the daemon (#438 criterion 3).
 *
 * The daemon counts consumers across clients, so a tab that leaves releases
 * its own consumer whether or not it started the tunnel, and never stops the
 * tunnel itself: a second client may still be showing it. Only against a
 * daemon that predates consumers (release answers 404) does the client fall
 * back to stopping a port its own departing owner held alone.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ApiRequestError } from '@/lib/api/http';
import { releasePortTunnel, stopPortTunnel } from '@/lib/api/tunnel-ports';
import { clearUrlTunnelConsumers, registerUrlTunnelConsumer, releaseUrlTunnelConsumers } from '../tunnel-consumers';
import { tunnelConsumerId } from '../tunnel-consumer-id';

vi.mock('@/lib/api/tunnel-ports', () => ({
  releasePortTunnel: vi.fn(),
  stopPortTunnel: vi.fn(),
}));

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  vi.clearAllMocks();
  clearUrlTunnelConsumers();
  vi.mocked(stopPortTunnel).mockResolvedValue(undefined);
  vi.mocked(releasePortTunnel).mockResolvedValue({ released: true, stopped: false });
});

describe('releasing a URL tab’s tunnel consumer', () => {
  it('closing the tab that started the tunnel releases it and does not stop it under another client', async () => {
    registerUrlTunnelConsumer('tab-1', { port: 5173, started: true, daemonHttpPort: 31415 });

    releaseUrlTunnelConsumers(['tab-1']);
    await flush();

    expect(releasePortTunnel).toHaveBeenCalledWith(31415, 5173, tunnelConsumerId('tab-1'));
    expect(stopPortTunnel).not.toHaveBeenCalled();
  });

  it('a tab that only adopted the tunnel still releases its consumer', async () => {
    registerUrlTunnelConsumer('tab-2', { port: 5173, started: false, daemonHttpPort: 31415 });

    releaseUrlTunnelConsumers(['tab-2']);
    await flush();

    expect(releasePortTunnel).toHaveBeenCalledWith(31415, 5173, tunnelConsumerId('tab-2'));
  });

  it('a retarget releases the old port’s consumer', async () => {
    registerUrlTunnelConsumer('tab-1', { port: 5173, started: true, daemonHttpPort: 31415 });
    registerUrlTunnelConsumer('tab-1', { port: 4000, started: false, daemonHttpPort: 31415 });
    await flush();

    expect(releasePortTunnel).toHaveBeenCalledTimes(1);
    expect(releasePortTunnel).toHaveBeenCalledWith(31415, 5173, tunnelConsumerId('tab-1'));
  });

  it('consumer ids are per tab and stable for a client', () => {
    expect(tunnelConsumerId('tab-1')).toMatch(/^.+:tab-1$/);
    expect(tunnelConsumerId('tab-1')).toBe(tunnelConsumerId('tab-1'));
    expect(tunnelConsumerId('tab-1')).not.toBe(tunnelConsumerId('tab-2'));
  });
});

describe('a daemon that predates consumers', () => {
  beforeEach(() => {
    vi.mocked(releasePortTunnel).mockRejectedValue(new ApiRequestError('Not found', [], 404));
  });

  it('falls back to stopping a port the departing owner held alone', async () => {
    registerUrlTunnelConsumer('tab-1', { port: 5173, started: true, daemonHttpPort: 31415 });

    releaseUrlTunnelConsumers(['tab-1']);
    await flush();

    expect(stopPortTunnel).toHaveBeenCalledWith(31415, 5173);
  });

  it('never stops a port this client only adopted', async () => {
    registerUrlTunnelConsumer('tab-2', { port: 5173, started: false, daemonHttpPort: 31415 });

    releaseUrlTunnelConsumers(['tab-2']);
    await flush();

    expect(stopPortTunnel).not.toHaveBeenCalled();
  });

  it('does not fall back on any other release failure', async () => {
    vi.mocked(releasePortTunnel).mockRejectedValue(new ApiRequestError('Server error', [], 500));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    registerUrlTunnelConsumer('tab-1', { port: 5173, started: true, daemonHttpPort: 31415 });

    releaseUrlTunnelConsumers(['tab-1']);
    await flush();

    expect(stopPortTunnel).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
