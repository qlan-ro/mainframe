/** A launch-config preview tab: its process controls, its webview's life, and remote-daemon tunnels. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useSandboxStore } from '@/store/sandbox';
import {
  get,
  host,
  pickRow,
  mocks,
  mount,
  native,
  query,
  renderPreview,
  sandbox,
  SCOPE,
  setStatus,
} from './preview-fixture';

const TUNNEL = 'https://web.trycloudflare.com';

afterEach(() => {
  // jsdom's frame loop stalls if a frame it queued on the fake clock never runs.
  if (vi.isFakeTimers()) vi.runOnlyPendingTimers();
  vi.useRealTimers();
});

it.each([
  ['a chat', { chatId: 'chat-1' }, 'chat-1'],
  ['the folder picked before the first message', { draftFolder: '/wt' }, { folder: '/wt' }],
])('runs a stopped config, and restarts a running one, in %s', async (_place, place, scope) => {
  mocks.place = place;
  const call = [31415, 'proj', 'web', scope];
  renderPreview();
  expect(query('run-stop')).not.toBeInTheDocument();
  fireEvent.click(get('body-cta'));
  expect(mocks.start).toHaveBeenCalledExactlyOnceWith(...call);

  await setStatus('running');
  expect(query('run-start')).not.toBeInTheDocument();
  expect(query('run-stop')).toBeNull();
  await pickRow('Restart');
  await waitFor(() => expect(mocks.start).toHaveBeenCalledTimes(2));
  expect(mocks.stop).toHaveBeenCalledExactlyOnceWith(...call);

  await pickRow('Clear saved data and reload');
  expect(native.handle.clearCache).toHaveBeenCalledTimes(1);
});

it('keeps a webview up only while its own process runs, re-anchored when the device frame changes', async () => {
  await setStatus('running', 'another-project:/wt');
  const { unmount } = renderPreview();
  expect(get('body-stopped')).toBeInTheDocument();
  await setStatus('starting');
  expect(mount).not.toHaveBeenCalled();

  await setStatus('running');
  expect(mount).toHaveBeenCalledExactlyOnceWith(expect.any(HTMLElement), 'http://localhost:3000', {
    projectId: 'proj',
    device: 'desktop',
  });
  const desktopFrame = mount.mock.calls[0]![0];
  expect(get('body-running')).toContainElement(desktopFrame);
  fireEvent.click(get('device-mobile'));
  expect(native.handle.reanchor).toHaveBeenCalledTimes(1);
  const phoneFrame = native.handle.reanchor.mock.calls[0]![0];
  expect(phoneFrame).not.toBe(desktopFrame);
  expect(get('body-running')).toContainElement(phoneFrame);
  expect(mount).toHaveBeenCalledTimes(1);

  // Left alive, the native webview would stay composited over the app.
  await setStatus('stopped');
  expect(native.handle.destroy).toHaveBeenCalledTimes(1);
  await setStatus('running');
  expect(mount).toHaveBeenCalledTimes(2);
  await act(async () => useSandboxStore.setState({ processStatuses: { [SCOPE]: {} } }));
  expect(native.handle.destroy).toHaveBeenCalledTimes(2);
  await setStatus('running');
  unmount();
  expect(native.handle.destroy).toHaveBeenCalledTimes(3);
});

it('opens in the browser what the webview shows: localhost on a local daemon', async () => {
  await setStatus('running');
  renderPreview();
  fireEvent.click(get('url-open-browser'));
  expect(host.shell.openExternal).toHaveBeenLastCalledWith('http://localhost:3000');
  act(() => native.page.navigated('http://localhost:3000/deep'));
  fireEvent.click(get('url-open-browser'));
  expect(host.shell.openExternal).toHaveBeenLastCalledWith('http://localhost:3000/deep');
  expect(native.handle.navigate).not.toHaveBeenCalled();
});

it('waits for the tunnel of a remote daemon, mounts it, and follows it to a new address until it fails', async () => {
  mocks.isLocal = false;
  await setStatus('running');
  renderPreview();
  expect(get('tunnel-pending')).toBeInTheDocument();
  expect(get('url-open-browser')).toHaveAttribute('aria-disabled', 'true');
  expect(mount).not.toHaveBeenCalled();

  await act(async () => sandbox().setTunnelUrl(SCOPE, 'web', TUNNEL));
  expect(query('tunnel-pending')).not.toBeInTheDocument();
  expect(mount).toHaveBeenCalledExactlyOnceWith(expect.any(HTMLElement), TUNNEL, expect.anything());
  fireEvent.click(get('url-open-browser'));
  expect(host.shell.openExternal).toHaveBeenCalledExactlyOnceWith(TUNNEL);

  await act(async () => sandbox().setTunnelUrl(SCOPE, 'web', 'https://next.trycloudflare.com'));
  expect(native.handle.navigate).toHaveBeenCalledExactlyOnceWith('https://next.trycloudflare.com');
  expect(mount).toHaveBeenCalledTimes(1);

  await act(async () => sandbox().setTunnelError(SCOPE, 'web', 'cloudflared exited'));
  expect(get('body-tunnel-failed')).toHaveTextContent('cloudflared exited');
  expect(native.handle.destroy).toHaveBeenCalledTimes(1);
});

it.each([
  ['Cloudflare Tunnel isn’t installed on the worker.', 'cloudflared missing', 0],
  ['It took too long.', null, 20_000],
])('shows a tunnel that failed (%s) over a console drawer, and toasts once', async (reason, error, after) => {
  vi.useFakeTimers();
  mocks.isLocal = false;
  await setStatus('running');
  if (error) sandbox().setTunnelError(SCOPE, 'web', error);
  renderPreview();
  await act(() => vi.advanceTimersByTimeAsync(after));
  expect(get('body-tunnel-failed').textContent).toBe(
    `Couldn’t open the tunnel to this page · ${error ?? 'It took too long'}RetryRetry restarts the server. Its output is below.`,
  );
  expect(query('body-running')).not.toBeInTheDocument();
  expect(mount).not.toHaveBeenCalled();
  expect(screen.getByTestId('run-console-drawer')).toBeInTheDocument();
  expect(mocks.toastError.mock.calls).toEqual([
    ['Couldn’t open the tunnel to this page', { description: reason, details: error ?? undefined }],
  ]);
});

it('refits the webview when the window resizes, until it unmounts', async () => {
  const resize = async () => {
    native.handle.refit.mockClear();
    window.dispatchEvent(new Event('resize'));
    await new Promise((resolve) => requestAnimationFrame(resolve));
  };
  await setStatus('running');
  const { unmount } = renderPreview();
  await resize();
  expect(native.handle.refit).toHaveBeenCalled();
  unmount();
  await resize();
  expect(native.handle.refit).not.toHaveBeenCalled();
});
