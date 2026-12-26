/**
 * UrlTabInstance on a local daemon, where no address needs a tunnel: the webview lifecycle, the
 * toolbar, and the address bar that stays live when nothing is mounted (#281).
 */
import { fireEvent, screen } from '@testing-library/react';
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { daemonSays, handle, launch, mount, renderTab } from './url-tab-tunnel-harness';
import { rememberAddress } from '../AddressSuggestions';
import { useDaemonIsLocal } from '@/lib/daemon/use-daemon-is-local';
import { useLayoutStore } from '@/store/layout';
import { useRecentAddresses } from '@/store/recent-addresses';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { subscribeToUrlTabIntents } from '@/store/url-tab-intent-subscriber';

beforeEach(() => {
  vi.mocked(useDaemonIsLocal).mockReturnValue(true);
  useRecentAddresses.setState({ places: {} });
});

it('loads a local address with no launch config and keeps one webview until it unmounts', () => {
  const { unmount } = renderTab('http://localhost:5173/');

  expect(mount).toHaveBeenCalledWith(expect.anything(), 'http://localhost:5173/', {
    projectId: 'proj-A',
    device: 'desktop',
  });
  expect(screen.getByTestId('url-tab-instance-t1')).toContainElement(screen.getByTestId('url-tab-body-loaded'));

  // The device toggle is the v2 Tabs recipe — triggers activate on mouse-down.
  fireEvent.click(screen.getByTestId('preview-device-mobile'));
  expect(handle.reanchor).toHaveBeenCalled();
  expect(mount).toHaveBeenCalledTimes(1);
  expect(handle.destroy).not.toHaveBeenCalled();

  unmount();
  expect(handle.destroy).toHaveBeenCalled();
});

it('has the browsing and capture controls, and none that run a process (AC5)', () => {
  renderTab('http://localhost:5173/');

  const toolbar = screen.getByTestId('url-tab-toolbar');
  for (const id of ['preview-url-input', 'preview-url-reload', 'preview-url-open-browser', 'preview-toolbar-inspect']) {
    expect(toolbar).toContainElement(screen.getByTestId(id));
  }
  for (const id of ['preview-run-start', 'preview-run-stop', 'preview-toolbar']) {
    expect(screen.queryByTestId(id)).toBeNull();
  }

  expect(screen.queryByTestId('url-tab-inspect-active-indicator')).toBeNull();
  fireEvent.click(screen.getByTestId('preview-toolbar-inspect'));
  const hint = screen.getByTestId('url-tab-inspect-active-indicator');
  expect(screen.getByTestId('url-tab-body-loaded')).not.toContainElement(hint);
});

it.each([
  ['', 'url-tab-body-blank', 'Type an address above'],
  ['   ', 'url-tab-body-invalid', 'can’t be opened'],
  ['not a url', 'url-tab-body-invalid', 'not a url'],
])('mounts nothing for the unusable address "%s" and keeps the input live (AC6)', (url, body, text) => {
  renderTab(url);

  expect(screen.getByTestId(body)).toHaveTextContent(text);
  expect(screen.queryByTestId('url-tab-retry')).toBeNull();
  expect(mount).not.toHaveBeenCalled();
  expect(screen.getByTestId('preview-url-input')).toBeEnabled();
});

it('commits a new address with nothing mounted (D9)', () => {
  vi.mocked(useDaemonIsLocal).mockReturnValue(false);
  daemonSays('error', { port: 9999, error: 'boom' });
  const url = 'http://localhost:9999/';
  useLayoutStore.setState({
    run: {
      dir: 'v',
      flex: [1],
      panes: [{ id: 'pane-1', active: 't1', tabs: [{ id: 't1', kind: 'url', title: url, url }] }],
    },
  });
  renderTab(url);
  expect(screen.getByTestId('url-tab-body-failed')).toBeInTheDocument();

  const input = screen.getByTestId('preview-url-input');
  fireEvent.change(input, { target: { value: 'localhost:5173' } });
  fireEvent.keyDown(input, { key: 'Enter' });

  expect(useLayoutStore.getState().run?.panes[0]?.tabs[0]).toMatchObject({
    url: 'http://localhost:5173/',
    title: 'localhost:5173',
  });
  expect(mount).not.toHaveBeenCalled();
});

it('gives the address bar of a tab opened blank the keyboard once, and a restored blank tab none', () => {
  const unsubscribe = subscribeToUrlTabIntents();
  useLayoutStore.setState({ run: null });
  const box = document.body.appendChild(document.createElement('textarea'));
  box.focus();
  const restored = renderTab('');
  expect(box).toHaveFocus();
  restored.unmount();

  emitSurfaceIntent({ type: 'open-url-tab' });
  const { id } = useLayoutStore.getState().run!.panes[0]!.tabs[0]!;
  const opened = renderTab('', { tabId: id });
  expect(screen.getByTestId('preview-url-input')).toHaveFocus();
  opened.unmount();

  box.focus();
  renderTab('', { tabId: id });
  expect(box).toHaveFocus();
  box.remove();
  unsubscribe();
});

it.each<[string, leave: (pane: string) => void]>([
  ['another tab', (pane) => useLayoutStore.getState().activateRunTab(pane, 'before')],
  ['another session', () => useLayoutStore.getState().setActiveSession('chat-2')],
])('takes no keyboard for a blank tab that shows only after %s was picked', (_name, leave) => {
  onTestFinished(subscribeToUrlTabIntents());
  const before = { id: 'before', kind: 'terminal', title: 'zsh' } as const;
  const pane = { id: 'pane-1', active: 'before', tabs: [before] };
  useLayoutStore.setState({
    activeSessionId: 'chat-1',
    sessions: new Map(),
    run: { dir: 'v', flex: [1], panes: [pane] },
  });
  emitSurfaceIntent({ type: 'open-url-tab' });
  const { id } = useLayoutStore.getState().run!.panes[0]!.tabs[1]!;
  leave('pane-1');
  useLayoutStore.getState().setActiveSession('chat-1');
  useLayoutStore.getState().activateRunTab('pane-1', id);
  renderTab('', { tabId: id });
  expect(document.body).toHaveFocus();
});

it('suggests the addresses typed in this project, and forgets one that carries a sign-in', () => {
  rememberAddress('proj-A', 'https://docs.example.test/help?page=2#setup');
  rememberAddress('proj-B', 'https://other.example.test/');
  for (const secret of ['/?session=example', '/?access_token=example', '/#/done?id_token=example'])
    rememberAddress('proj-A', 'https://private.example.test' + secret);
  renderTab('');
  expect(screen.getByText('Recent')).toBeVisible();
  expect(screen.getByText('docs.example.test/help?page=2#setup')).toBeVisible();
  expect(screen.queryByText(/other.example.test|private.example.test/)).toBeNull();
});

it('still suggests a typed address after a restart', async () => {
  rememberAddress('proj-A', 'https://kept.example.test/');
  const stored = localStorage.getItem('mf:recent-addresses')!;
  useRecentAddresses.setState({ places: {} });
  localStorage.setItem('mf:recent-addresses', stored);
  await useRecentAddresses.persist.rehydrate();
  renderTab('');
  expect(screen.getByText('kept.example.test')).toBeVisible();
});

it('offers every running server of the project, whether or not it has a tab', async () => {
  launch.configs = [
    { name: 'web', port: 5173, url: null },
    { name: 'storybook', port: 6006, url: null },
    { name: 'worker', port: null, url: null },
    { name: 'docs', port: 4000, url: null },
  ];
  launch.statuses = { web: 'running', storybook: 'running', worker: 'running', docs: 'stopped' };
  renderTab('');
  expect(await screen.findByText('Running now')).toBeVisible();
  expect(screen.getAllByTestId(/^url-server-/).map((row) => row.textContent)).toEqual([
    'weblocalhost:5173',
    'storybooklocalhost:6006',
  ]);
});
