/**
 * UrlTabInstance — which tunnels a closing tab may take down (#281 D10/AC12, #438).
 *
 * A daemon that predates consumers answers a release with 404, and the client then stops the port
 * itself if this tab started its tunnel. So a claim the tab wrongly lost leaks cloudflared, and one
 * it wrongly kept shows up as a stop of someone else's tunnel.
 */
import { act, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clickRetry, closeTab, daemonSays, ORIGIN, renderTab, settle, shownUrls } from './url-tab-tunnel-harness';
import { ApiRequestError } from '@/lib/api/http';
import { releasePortTunnel, startPortTunnel, stopPortTunnel } from '@/lib/api/tunnel-ports';
import { applyPortTunnelSnapshot } from '@/store/port-tunnels';
import { URL_TAB_TUNNEL_TIMEOUT_MS } from '../resolve-url-target';
import { releaseUrlTunnelConsumers } from '../tunnel-consumers';

const TAB = 'http://localhost:5173/';
const OTHER_TAB = 'http://localhost:4000/';
const FOREIGN = 'https://foreign.trycloudflare.com';

/** Leaves every start unanswered until the test settles it, by issue order. */
function holdStarts() {
  const starts: { answer: (url: string) => Promise<void>; refuse: (reason: string) => Promise<void> }[] = [];
  vi.mocked(startPortTunnel).mockImplementation(
    () =>
      new Promise((resolve, reject) => {
        starts.push({
          answer: (url) => act(async () => resolve({ url })),
          refuse: (reason) => act(async () => reject(new Error(reason))),
        });
      }),
  );
  return starts;
}

const passWatchdog = () => act(async () => vi.advanceTimersByTimeAsync(URL_TAB_TUNNEL_TIMEOUT_MS));

beforeEach(() => {
  vi.mocked(releasePortTunnel).mockRejectedValue(new ApiRequestError('Not found', [], 404));
});

describe('closing the tab stops the tunnel it started', () => {
  it('even when a hung earlier attempt rejects after a Retry succeeded', async () => {
    const starts = holdStarts();
    renderTab(TAB);
    daemonSays('error', { error: 'boom' });
    await clickRetry();
    daemonSays('ready', { url: ORIGIN });
    await starts[1]?.answer(ORIGIN);

    await starts[0]?.refuse('transport died');
    expect(screen.getByTestId('url-tab-body-loaded')).toBeInTheDocument();

    await closeTab();
    expect(vi.mocked(stopPortTunnel).mock.calls).toEqual([[31415, 5173]]);
  });

  it('even when the tunnel came up after the 120 s watchdog, which does not stop it loading (AC9)', async () => {
    vi.useFakeTimers();
    const starts = holdStarts();
    renderTab(TAB);
    daemonSays('starting');
    expect(screen.getByTestId('url-tab-body-pending')).toBeInTheDocument();
    await passWatchdog();
    expect(screen.getByTestId('url-tab-body-failed')).toHaveTextContent('did not produce a URL within 120 seconds');

    daemonSays('ready', { url: ORIGIN });
    await starts[0]?.answer(ORIGIN);
    expect(screen.getByTestId('url-tab-body-loaded')).toBeInTheDocument();

    await closeTab();
    expect(vi.mocked(stopPortTunnel).mock.calls).toEqual([[31415, 5173]]);
  });

  it('even when a session switch unmounted and remounted the tab in between', async () => {
    const { unmount } = renderTab(TAB);
    await settle();
    daemonSays('ready', { url: ORIGIN });

    unmount();
    renderTab(TAB);
    await settle();
    expect(screen.getByTestId('url-tab-body-loaded')).toBeInTheDocument();
    expect(startPortTunnel).toHaveBeenCalledTimes(2);
    expect(releasePortTunnel).not.toHaveBeenCalled();

    await closeTab();
    expect(vi.mocked(stopPortTunnel).mock.calls).toEqual([[31415, 5173]]);
  });
});

describe('closing the tab leaves a tunnel it did not start', () => {
  it.each<[how: string, play: () => Promise<unknown>]>([
    [
      'it joined one mid-start',
      async () => {
        daemonSays('starting');
        renderTab(TAB);
      },
    ],
    [
      'its own start was refused',
      async () => {
        vi.mocked(startPortTunnel).mockRejectedValueOnce(new Error('daemon says no'));
        renderTab(TAB);
      },
    ],
    [
      'its own was stopped and another started',
      async () => {
        renderTab(TAB);
        await settle();
        daemonSays('ready', { url: ORIGIN });
        daemonSays('stopped');
      },
    ],
    [
      'its own died and another started',
      async () => {
        renderTab(TAB);
        await settle();
        daemonSays('error', { error: 'cloudflared died' });
      },
    ],
    [
      'its own was stopped while the tab was unmounted',
      async () => {
        const { unmount } = renderTab(TAB);
        await settle();
        daemonSays('ready', { url: ORIGIN });
        unmount();
        daemonSays('stopped');
        daemonSays('ready', { url: FOREIGN });
        vi.mocked(startPortTunnel).mockResolvedValueOnce({ url: FOREIGN });
        renderTab(TAB);
      },
    ],
    [
      'Retry was pressed on its own before that was stopped',
      async () => {
        vi.useFakeTimers();
        holdStarts();
        renderTab(TAB);
        daemonSays('ready', { url: ORIGIN });
        await passWatchdog();
        await clickRetry();
        // One batch, so the tab never renders the port as free.
        act(() => {
          daemonSays('stopped');
          daemonSays('ready', { url: FOREIGN });
        });
      },
    ],
  ])('when %s', async (_how, play) => {
    await play();
    await settle();
    daemonSays('ready', { url: FOREIGN });

    await closeTab();
    expect(releasePortTunnel).toHaveBeenCalledWith(31415, 5173, expect.stringMatching(/:t1$/));
    expect(stopPortTunnel).not.toHaveBeenCalled();
  });

  it('when it retargets onto a tunnelled port, or comes back to one it left', async () => {
    const tab = renderTab(TAB);
    await settle();
    daemonSays('ready', { port: 4000, url: FOREIGN });
    await tab.show(OTHER_TAB);
    expect(vi.mocked(stopPortTunnel).mock.calls).toEqual([[31415, 5173]]);

    daemonSays('ready', { url: FOREIGN });
    await tab.show(TAB);
    await closeTab();
    expect(vi.mocked(stopPortTunnel).mock.calls).toEqual([[31415, 5173]]);
  });

  it('when another replaced its own on the port, which it joins before showing (#438)', async () => {
    const starts = holdStarts();
    renderTab(TAB);
    daemonSays('ready', { url: ORIGIN });
    await starts[0]?.answer(ORIGIN);
    expect(shownUrls()).toEqual([`${ORIGIN}/`]);

    // The `stopped` event was missed: the next snapshot carries the replacement.
    act(() => applyPortTunnelSnapshot([{ port: 5173, state: 'ready', url: FOREIGN, dnsVerified: true }]));
    expect(startPortTunnel).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('url-tab-body-pending')).toBeInTheDocument();
    expect(shownUrls()).toEqual([`${ORIGIN}/`]);

    await starts[1]?.answer(FOREIGN);
    expect(shownUrls()).toEqual([`${ORIGIN}/`, `${FOREIGN}/`]);

    await closeTab();
    expect(stopPortTunnel).not.toHaveBeenCalled();
  });
});

it('releases the claim of a start that lands after the tab moved or closed (#438)', async () => {
  vi.mocked(releasePortTunnel).mockResolvedValue({ released: false, stopped: false });
  const starts = holdStarts();
  const tab = renderTab(TAB);
  const { consumerId } = vi.mocked(startPortTunnel).mock.calls[0]![1];
  const left = [31415, 5173, consumerId];
  const closed = [31415, 4000, consumerId];

  await tab.show(OTHER_TAB);
  expect(vi.mocked(releasePortTunnel).mock.calls).toEqual([left]);
  await starts[0]?.answer(ORIGIN);
  expect(vi.mocked(releasePortTunnel).mock.calls).toEqual([left, left]);

  // The layout store releases and removes a closed tab in one update, so it never re-registers.
  await act(async () => {
    releaseUrlTunnelConsumers(['t1']);
    tab.unmount();
  });
  expect(vi.mocked(releasePortTunnel).mock.calls).toEqual([left, left, closed]);
  await starts[1]?.answer(FOREIGN);
  expect(vi.mocked(releasePortTunnel).mock.calls).toEqual([left, left, closed, closed]);
});
