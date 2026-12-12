/**
 * UrlTabInstance — a tunnel that is up before its DNS resolves (#281 D11, #438 criterion 6). The
 * tab loads it at once, offers a recheck when the daemon's DNS wait times out, and reloads the
 * page once, when a check succeeds.
 */
import { act, fireEvent, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { daemonSays, handle, ORIGIN, renderTab, settle } from './url-tab-tunnel-harness';
import { verifyPortTunnelDns } from '@/lib/api/tunnel-ports';
import { mfToast } from '@/lib/toast';
import { usePortTunnelsStore } from '@/store/port-tunnels';

const REPLACEMENT = 'https://xyz.trycloudflare.com';

const recheck = () => act(async () => void fireEvent.click(screen.getByTestId('url-tab-dns-retry')));

beforeEach(async () => {
  daemonSays('ready', { url: ORIGIN });
  renderTab('http://localhost:5173/app');
  await settle();
  expect(screen.queryByTestId('url-tab-dns-notice')).toBeNull();
  daemonSays('dns_verified', { url: ORIGIN, dnsVerified: false });
});

it('offers a recheck until one succeeds, then reloads the page once', async () => {
  const toast = vi.spyOn(mfToast, 'error');
  expect(screen.getByTestId('url-tab-body-loaded')).toBeInTheDocument();

  vi.mocked(verifyPortTunnelDns).mockRejectedValueOnce(new Error('Network request failed'));
  await recheck();
  expect(verifyPortTunnelDns).toHaveBeenCalledWith(31415, 5173);
  expect(toast).toHaveBeenCalledWith('Couldn’t check the tunnel for port 5173', {
    description: 'Network request failed',
  });
  expect(screen.getByTestId('url-tab-dns-notice')).toBeInTheDocument();

  vi.mocked(verifyPortTunnelDns).mockResolvedValueOnce({ dnsVerified: false, url: ORIGIN });
  await recheck();
  expect(screen.getByTestId('url-tab-dns-notice')).toBeInTheDocument();
  expect(handle.navigate).not.toHaveBeenCalled();

  vi.mocked(verifyPortTunnelDns).mockResolvedValueOnce({ dnsVerified: true, url: ORIGIN });
  await recheck();
  expect(usePortTunnelsStore.getState().byPort[5173]?.dnsVerified).toBe(true);
  expect(screen.queryByTestId('url-tab-dns-notice')).toBeNull();
  expect(handle.navigate.mock.calls).toEqual([[`${ORIGIN}/app`]]);
});

it('reloads once when the daemon broadcasts the recovery, however often it repeats it', () => {
  daemonSays('dns_verified', { url: ORIGIN, dnsVerified: true });
  daemonSays('dns_verified', { url: ORIGIN, dnsVerified: true });

  expect(screen.queryByTestId('url-tab-dns-notice')).toBeNull();
  expect(handle.navigate.mock.calls).toEqual([[`${ORIGIN}/app`]]);
});

it.each([{ dnsVerified: true, url: ORIGIN }, { dnsVerified: true }])(
  'discards the reply %o once another tunnel took the port',
  async (reply) => {
    let answer!: (value: typeof reply) => void;
    vi.mocked(verifyPortTunnelDns).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await recheck();

    daemonSays('stopped');
    daemonSays('ready', { url: REPLACEMENT });
    daemonSays('dns_verified', { url: REPLACEMENT, dnsVerified: false });
    await act(async () => answer(reply));

    expect(usePortTunnelsStore.getState().byPort[5173]).toMatchObject({
      url: REPLACEMENT,
      dnsVerified: false,
      dnsTimedOut: true,
    });
  },
);
