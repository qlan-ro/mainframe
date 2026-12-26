import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { fetchFile, local, native, open, show, file } from './workspace-html-harness';

it.each(['ready', 'failed'])('waits for the interactive report host to signal %s', async (result) => {
  const grant = {
    absolutePath: '/repo/wt/' + file,
    access: 'worktree',
    documentId: 'd'.repeat(22),
    ticket: 't'.repeat(43),
  };
  const report = { html: '<button>Next</button>', images: {}, scripts: {}, styles: {} };
  fetchFile
    .mockResolvedValueOnce(Response.json({ success: true, data: grant }))
    .mockResolvedValueOnce(Response.json(report));
  open();
  render(show());
  const frame = await screen.findByTestId<HTMLIFrameElement>('html-preview-frame');
  expect(frame.src).toBe(local.baseUrl + '/api/html-preview-document/workspace/host');
  expect(frame).not.toHaveAttribute('srcdoc');
  expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
  const sent = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {});
  fireEvent.load(frame);
  expect(native()).toHaveAttribute('aria-disabled', 'true');
  const port = sent.mock.calls[0]![1]!.transfer![0] as MessagePort;
  const received = new Promise((resolve) => {
    port.onmessage = ({ data }) => resolve(data);
  });
  port.postMessage('connected');
  expect(await received).toEqual(report);
  port.postMessage(result);
  port.close();
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  if (result === 'ready') expect(native()).not.toHaveAttribute('aria-disabled');
  else expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the interactive report');
});

it('replaces the sandbox when a verified development tunnel opens or closes', async () => {
  const { applyPortTunnelSnapshot, resetPortTunnels, setTunnelDaemonPort } = await import('@/store/port-tunnels');
  const { daemonWs } = await import('@/lib/daemon/ws-client');
  const online = vi.spyOn(daemonWs, 'connected', 'get').mockReturnValue(true);
  const url = 'https://guide.trycloudflare.com';
  const base = local.baseUrl + '/api/html-preview-document/workspace/host';
  const grant = {
    absolutePath: '/repo/wt/' + file,
    access: 'worktree',
    documentId: 'd'.repeat(22),
    ticket: 't'.repeat(43),
  };
  fetchFile
    .mockResolvedValueOnce(Response.json({ success: true, data: grant }))
    .mockResolvedValueOnce(Response.json({ html: '<script>run()</script>', scripts: {}, styles: {}, images: {} }));
  open();
  render(show());
  const frame = await screen.findByTestId<HTMLIFrameElement>('html-preview-frame');
  const current = () => screen.getByTestId<HTMLIFrameElement>('html-preview-frame');
  try {
    act(() => {
      setTunnelDaemonPort(4321);
      applyPortTunnelSnapshot([
        { port: 4321, state: 'ready', url: 'https://daemon.trycloudflare.com', dnsVerified: true },
        { port: 5000, state: 'ready', url, dnsVerified: false },
      ]);
    });
    expect(current()).toBe(frame);
    act(() => applyPortTunnelSnapshot([{ port: 5000, state: 'ready', url, dnsVerified: true }]));
    await waitFor(() =>
      expect(current().src).toBe(base + '?tunnels=ad49629e3ee87cdb77c3521725b053bfabbe1b5000b70705de1ad62bcb4a97ec'),
    );
    expect(frame.isConnected).toBe(false);
    const connected = current();
    act(() => resetPortTunnels());
    expect(connected.isConnected).toBe(false);
    expect(current().src).toBe(base);
  } finally {
    online.mockRestore();
    act(() => resetPortTunnels());
  }
});
