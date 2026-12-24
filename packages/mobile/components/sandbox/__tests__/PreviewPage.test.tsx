import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, fireEvent } from '@testing-library/react';
import React from 'react';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { WifiOff: Icon, Play: Icon };
});
vi.mock('../../ui/spin', () => ({
  Spin: ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID }),
}));
vi.mock('react-native-webview', () => ({
  WebView: ({ renderError }: { renderError?: () => React.ReactNode }) =>
    renderError ? React.createElement(React.Fragment, null, renderError()) : null,
}));

import { PreviewPage } from '../PreviewPage';
import { routeEvent } from '../../../lib/event-router';
import { useSandboxStore } from '../../../store/sandbox';

function resetStore() {
  useSandboxStore.setState({
    processStatuses: new Map(),
    logs: new Map(),
    tunnelUrls: new Map(),
    consoleVisible: false,
  });
}

describe('PreviewPage', () => {
  beforeEach(() => {
    resetStore();
  });

  it('shows the not-running empty state when the process is stopped', () => {
    const { getByTestId } = render(<PreviewPage projectId="p1" configName="web" />);
    expect(getByTestId('preview-page-stopped')).toBeTruthy();
  });

  it('shows the starting empty state while the process boots without a tunnel', () => {
    useSandboxStore.getState().setProcessStatus('p1', 'web', 'starting');
    const { getByTestId } = render(<PreviewPage projectId="p1" configName="web" />);
    expect(getByTestId('preview-page-starting')).toBeTruthy();
  });

  it('says the tunnel failed instead of loading its last address or waiting for one, until the config stops', () => {
    const scope = { projectId: 'p1', effectivePath: '/p1', name: 'web' };
    routeEvent({ type: 'launch.status', ...scope, status: 'running' });
    routeEvent({ type: 'launch.tunnel', ...scope, url: 'https://died.trycloudflare.com' });
    routeEvent({ type: 'launch.tunnel.failed', ...scope, error: 'cloudflared exited' });
    const { getByTestId, queryByTestId } = render(<PreviewPage projectId="p1" configName="web" />);
    expect(getByTestId('preview-page-tunnel-failed').textContent).toContain('cloudflared exited');
    expect(queryByTestId('preview-page-starting')).toBeNull();

    act(() => routeEvent({ type: 'launch.status', ...scope, status: 'failed' }));
    expect(getByTestId('preview-page-stopped').textContent).toContain('Failed to start');
    act(() => routeEvent({ type: 'launch.status', ...scope, status: 'running' }));
    expect(getByTestId('preview-page-starting')).toBeTruthy();
  });

  it('renders the tunnel host with the scheme stripped on error', () => {
    useSandboxStore.getState().setProcessStatus('p1', 'web', 'running');
    useSandboxStore.getState().setTunnelUrl('p1', 'web', 'https://foo-bar.tunnel.dev');
    const { getByTestId } = render(<PreviewPage projectId="p1" configName="web" />);
    expect(getByTestId('preview-page-tunnel-error').textContent).toContain('foo-bar.tunnel.dev');
    expect(getByTestId('preview-page-tunnel-error').textContent).not.toContain('https://');
  });

  it('fires retry when the Retry now button is pressed', () => {
    useSandboxStore.getState().setProcessStatus('p1', 'web', 'running');
    useSandboxStore.getState().setTunnelUrl('p1', 'web', 'https://foo-bar.tunnel.dev');
    const { getByTestId } = render(<PreviewPage projectId="p1" configName="web" />);
    expect(() => fireEvent.click(getByTestId('preview-page-retry'))).not.toThrow();
  });

  it('does not render a Configure button in the tunnel-error state', () => {
    useSandboxStore.getState().setProcessStatus('p1', 'web', 'running');
    useSandboxStore.getState().setTunnelUrl('p1', 'web', 'https://foo-bar.tunnel.dev');
    const { queryByTestId } = render(<PreviewPage projectId="p1" configName="web" />);
    expect(queryByTestId('preview-page-configure')).toBeNull();
  });

  it('falls back to the starting placeholder instead of mounting a WebView for a non-http(s) tunnel url', () => {
    useSandboxStore.getState().setProcessStatus('p1', 'web', 'running');
    useSandboxStore.getState().setTunnelUrl('p1', 'web', 'data:text/html,not-a-real-tunnel');
    const { getByTestId, queryByTestId } = render(<PreviewPage projectId="p1" configName="web" />);
    expect(getByTestId('preview-page-starting')).toBeTruthy();
    expect(queryByTestId('preview-page-tunnel-error')).toBeNull();
  });
});
