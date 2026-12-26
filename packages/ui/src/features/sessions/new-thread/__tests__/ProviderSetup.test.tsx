import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, it, expect, vi } from 'vitest';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { getHost, resetHostForTesting, setHostForTesting } from '@/lib/host';
import { useAdaptersStore } from '@/store/adapters';
import { ProviderSetup } from '../ProviderSetup';

afterEach(() => {
  resetHostForTesting();
  vi.unstubAllGlobals();
  useAdaptersStore.setState({ byId: {} });
});

it('waits for the local check, then offers sign-in after the requested install', async () => {
  const host = getHost();
  setHostForTesting({
    ...host,
    daemon: { ...host.daemon, port: async () => 31524 },
    app: { ...host.app, getLocalProviderSetupToken: async () => crypto.randomUUID() },
  });
  const adapters = (installed: boolean) => ({ claude: { id: 'claude', installed } as AdapterInfo });
  let installed = false;
  const rows = () => [
    { provider: 'claude', installed, account: 'signed-out' },
    { provider: 'codex', installed: false, account: 'unknown' },
  ];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/claude/install') && init.method === 'POST') installed = true;
    const data = url.endsWith('/adapters')
      ? Object.values(adapters(installed))
      : url.endsWith('/install')
        ? rows()[0]
        : rows();
    return Response.json({ success: true, data });
  });
  render(<ProviderSetup />);
  expect(screen.queryByText('Not installed')).toBeNull();
  act(() => useAdaptersStore.setState({ byId: adapters(false) }));
  const buttons = await screen.findAllByRole('button', { name: 'Install' });
  expect(buttons).toHaveLength(2);
  fireEvent.click(buttons[0]!);
  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Install' })).toBeVisible();
});
