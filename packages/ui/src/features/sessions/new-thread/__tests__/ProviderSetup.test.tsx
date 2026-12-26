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
  const openExternal = vi.fn().mockResolvedValue(undefined);
  setHostForTesting({
    ...host,
    shell: { ...host.shell, openExternal },
    daemon: { ...host.daemon, port: async () => 31524 },
    app: { ...host.app, getLocalProviderSetupToken: async () => 'app-token' },
  });
  const adapters = (installed: boolean) => ({ claude: { id: 'claude', installed } as AdapterInfo });
  let installed = false;
  let signingIn = false;
  const signInUrl = 'https://example.test/sign-in';
  const rows = (forApp = false) => [
    {
      provider: 'claude',
      installed,
      account: 'signed-out',
      run: signingIn ? { state: 'running', step: 'sign-in', ...(forApp && { signInUrl }) } : undefined,
    },
    { provider: 'codex', installed: false, account: 'unknown' },
  ];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/claude/install') && init.method === 'POST') installed = true;
    if (url.endsWith('/claude/sign-in')) signingIn = true;
    const data = url.endsWith('/adapters')
      ? Object.values(adapters(installed))
      : url.endsWith('/install') || url.endsWith('/sign-in')
        ? rows()[0]
        : rows(new Headers(init.headers).get('authorization') === 'Bearer app-token');
    return Response.json({ success: true, data });
  });
  render(<ProviderSetup />);
  expect(screen.queryByText('Not installed')).toBeNull();
  act(() => useAdaptersStore.setState({ byId: adapters(false) }));
  const buttons = await screen.findAllByRole('button', { name: 'Install' });
  expect(buttons).toHaveLength(2);
  fireEvent.click(buttons[0]!);
  expect(await screen.findByRole('button', { name: 'Sign in…' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Install' })).toBeVisible();
  expect(screen.getByText('Needs sign-in')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Sign in…' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Open sign-in page' }));
  expect(openExternal).toHaveBeenCalledWith(signInUrl);
  expect(screen.getByRole('button', { name: 'Cancel sign-in' })).toBeVisible();
});
