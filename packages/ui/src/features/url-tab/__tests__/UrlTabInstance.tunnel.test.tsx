/**
 * UrlTabInstance on a remote daemon: what a localhost tab asks the daemon for, and what it shows
 * until its own start is acknowledged, refused, or overtaken (#281, #438).
 */
import { act, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  clickRetry,
  closeTab,
  daemonSays,
  handle,
  mount,
  ORIGIN,
  renderTab,
  settle,
  shownUrls,
} from './url-tab-tunnel-harness';
import { listPortTunnels, releasePortTunnel, startPortTunnel } from '@/lib/api/tunnel-ports';
import { usePortTunnelsStore } from '@/store/port-tunnels';
import { PORT_TUNNEL_SEED_TIMEOUT_MS, seedPortTunnels } from '@/store/port-tunnels-seed';

const APP = 'http://localhost:5173/app?x=1#top';
const TUNNELLED = `${ORIGIN}/app?x=1#top`;

it('asks for nothing until it is first shown, then stays loaded while hidden', async () => {
  const tab = renderTab(APP, { visible: false });
  await closeTab();
  expect(releasePortTunnel).not.toHaveBeenCalled();
  expect(startPortTunnel).not.toHaveBeenCalled();
  expect(mount).not.toHaveBeenCalled();

  await tab.show(APP);
  expect(startPortTunnel).toHaveBeenCalledWith(31415, {
    port: 5173,
    chatId: 'chat-1',
    consumerId: expect.stringMatching(/^.+:t1$/),
    scheme: 'http',
  });
  expect(shownUrls()).toEqual([TUNNELLED]);

  await tab.show(APP, false);
  expect(handle.destroy).not.toHaveBeenCalled();
  expect(startPortTunnel).toHaveBeenCalledTimes(1);
});

it('keeps a tunnel that is already up pending until the daemon acknowledges the join (#438)', async () => {
  daemonSays('ready', { url: ORIGIN });
  renderTab(APP);

  expect(screen.getByTestId('url-tab-body-pending')).toHaveTextContent('port 5173');
  expect(screen.queryByTestId('url-tab-retry')).toBeNull();
  expect(mount).not.toHaveBeenCalled();

  await settle();
  expect(screen.getByTestId('url-tab-body-loaded')).toBeInTheDocument();
  expect(startPortTunnel).toHaveBeenCalledTimes(1);
  expect(shownUrls()).toEqual([TUNNELLED]);
});

it('shows a refused join as a failure, never as a working preview (#438)', async () => {
  daemonSays('ready', { url: ORIGIN });
  vi.mocked(startPortTunnel).mockRejectedValueOnce(new Error('Chat not found'));
  renderTab(APP);
  await settle();

  expect(screen.getByTestId('url-tab-body-failed')).toHaveTextContent('Chat not found');
  expect(mount).not.toHaveBeenCalled();
});

it('asks the daemon to keep an HTTPS dev server’s scheme and loads through that tunnel (#438)', async () => {
  usePortTunnelsStore.setState({ httpsOrigins: true });
  renderTab('https://localhost:8443/app');

  expect(startPortTunnel).toHaveBeenCalledWith(31415, expect.objectContaining({ port: 8443, scheme: 'https' }));
  daemonSays('ready', { port: 8443, url: ORIGIN, scheme: 'https' });
  await settle();
  expect(shownUrls()).toEqual([`${ORIGIN}/app`]);
});

it.each([
  ['http://localhost:22/', 'Port must be 1024 or higher'],
  ['http://localhost:31415/', 'This is Mainframe’s own port, which can’t be tunnelled'],
  ['https://localhost:8443/app', 'can’t tunnel HTTPS dev servers'],
])('rejects %s before requesting a tunnel (AC10, #438)', async (url, reason) => {
  renderTab(url);
  await settle();

  expect(screen.getByTestId('url-tab-body-rejected')).toHaveTextContent(reason);
  expect(screen.queryByTestId('url-tab-retry')).toBeNull();
  expect(startPortTunnel).not.toHaveBeenCalled();
  expect(mount).not.toHaveBeenCalled();
});

it.each<[body: string, text: string, starts: number, play: () => Promise<void>]>([
  [
    'failed',
    'boom',
    0,
    async () => {
      daemonSays('error', { error: 'boom' });
      renderTab(APP);
    },
  ],
  [
    'stopped',
    'port 5173 was stopped',
    1,
    async () => {
      renderTab(APP);
      await settle();
      daemonSays('ready', { url: ORIGIN });
      daemonSays('stopped');
    },
  ],
])('leaves a %s tunnel alone until Retry starts it again (AC9, D14)', async (body, text, starts, play) => {
  await play();
  await settle();
  expect(screen.getByTestId(`url-tab-body-${body}`)).toHaveTextContent(text);
  expect(startPortTunnel).toHaveBeenCalledTimes(starts);

  await clickRetry();
  expect(startPortTunnel).toHaveBeenCalledTimes(starts + 1);
  expect(screen.getByTestId('url-tab-body-loaded')).toBeInTheDocument();
});

it('recovers through Retry from a tunnel-list fetch that hung, then failed (#438)', async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  usePortTunnelsStore.setState({ daemonPort: null });
  vi.mocked(listPortTunnels).mockImplementationOnce(
    (_port, signal) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason));
      }),
  );
  seedPortTunnels(31415);
  renderTab(APP);
  expect(screen.getByTestId('url-tab-body-pending')).toBeInTheDocument();

  await act(async () => vi.advanceTimersByTimeAsync(PORT_TUNNEL_SEED_TIMEOUT_MS));
  expect(screen.getByTestId('url-tab-body-failed')).toHaveTextContent(
    'Couldn’t load the worker’s tunnel settings: no answer after 10 seconds',
  );

  vi.mocked(listPortTunnels).mockRejectedValueOnce(new Error('Network request failed'));
  await clickRetry();
  expect(screen.getByTestId('url-tab-body-failed')).toHaveTextContent('Network request failed');
  expect(startPortTunnel).not.toHaveBeenCalled();

  vi.mocked(listPortTunnels).mockResolvedValueOnce({ tunnels: [], daemonPort: 31415 });
  await clickRetry();
  expect(startPortTunnel).toHaveBeenCalledTimes(1);
  expect(shownUrls()).toEqual([TUNNELLED]);
});
