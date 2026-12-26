/** The devices of other people this person confirmed, on each of their workers. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TrustedPeer } from '@qlan-ro/mainframe-client-core/api/cloud-relay-device';
import { useCloudAccount, type Account } from '@/features/cloud/account';
import { useKnownCloud } from '@/features/cloud/known';
import { jamesMember, oliviaMember, ownerProject } from '@/features/cloud-team/__tests__/fixtures';
import { app, click, network } from './account-harness';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';

beforeEach(() => void render(<ConfirmDialogHost />));

const local = vi.hoisted(() => ({ trusted: vi.fn(), distrust: vi.fn() }));
vi.mock('@/features/cloud/relay-device', () => ({ relayDevice: local }));

const peer = (over: Partial<TrustedPeer> = {}): TrustedPeer => ({
  userId: oliviaMember.id,
  membershipId: oliviaMember.membershipId,
  publicKey: 'key-laptop',
  trustedAt: '2026-12-20T09:00:00Z',
  ...over,
});
const members = vi.fn();
let elsewhere: TrustedPeer[] = [];

beforeEach(() => {
  elsewhere = [];
  members.mockReset().mockResolvedValue([jamesMember, oliviaMember]);
  local.trusted.mockReset().mockResolvedValue([peer()]);
  local.distrust.mockReset().mockResolvedValue({ removed: true });
  const signal = new AbortController().signal;
  const account = { profile: jamesMember, api: { members }, signal, transport: vi.fn() } as unknown as Account;
  useCloudAccount.setState({ account });
  const { id, name } = jamesMember;
  useKnownCloud.setState({ known: { profile: { id, name }, projects: [ownerProject], members: {}, savedAt: 'now' } });
  network.mockImplementation(async (url) => {
    if (!url.endsWith('/api/relay/trusted')) return Response.json({ success: true, data: null });
    if (url.includes('studio')) return Response.json({ success: true, data: elsewhere });
    return Response.json({ success: true, data: [] });
  });
});
afterEach(() => {
  act(() => {
    useCloudAccount.setState({ account: null });
    useKnownCloud.setState({ known: null });
  });
});
const openMenu = async (id: string) => fireEvent.keyDown(await screen.findByTestId(`${id}-menu`), { key: 'Enter' });

it('names whose device it is, and removes it once that is confirmed', async () => {
  render(app());
  const row = await screen.findByTestId('trusted-device-local-key-laptop');
  await waitFor(() => expect(row).toHaveTextContent('Olivia’s device'));
  expect(row).toHaveTextContent('Northwind · Trusted Dec 20, 2026 · On this Mac');
  await openMenu('trusted-device-local-key-laptop');
  await click('trusted-device-local-key-laptop-remove');
  expect(screen.getByTestId('trusted-device-remove')).toHaveTextContent('Olivia has to compare codes with you again');
  expect(local.distrust).not.toHaveBeenCalled();
  local.trusted.mockResolvedValue([]);
  await click('trusted-device-remove-confirm');
  expect(local.distrust).toHaveBeenCalledWith(peer());
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Trusted devices' })).toBeNull());
});

it('lists a device once for somebody who joined twice, and removes all its trust', async () => {
  const twice = [peer({ membershipId: 'mem-ended', trustedAt: '2026-12-01T09:00:00Z' }), peer()];
  local.trusted.mockResolvedValue(twice);
  render(app());
  await waitFor(() => expect(screen.getAllByText('Olivia’s device')).toHaveLength(1));
  expect(screen.getByTestId('trusted-device-local-key-laptop')).toHaveTextContent('Trusted Dec 20, 2026');
  await openMenu('trusted-device-local-key-laptop');
  await click('trusted-device-local-key-laptop-remove');
  await click('trusted-device-remove-confirm');
  expect(local.distrust.mock.calls.flat()).toEqual(expect.arrayContaining(twice));
});

it('keeps the device and says why when it couldn’t be removed', async () => {
  local.distrust.mockRejectedValue(new Error('Could not connect to the local worker.'));
  render(app());
  await openMenu('trusted-device-local-key-laptop');
  await click('trusted-device-local-key-laptop-remove');
  await click('trusted-device-remove-confirm');
  expect(screen.getByTestId('trusted-device-remove')).toHaveTextContent('Could not connect to the local worker.');
});

it('lists the devices another worker trusts, which can only be removed there', async () => {
  local.trusted.mockResolvedValue([]);
  elsewhere = [peer({ publicKey: 'key-phone', userId: 'gone', membershipId: 'gone' })];
  render(app());
  const row = await screen.findByTestId('trusted-device-studio-key-phone');
  expect(row).toHaveTextContent('Unknown person’s device');
  expect(row).toHaveTextContent('On Studio Mac');
  await openMenu('trusted-device-studio-key-phone');
  const item = screen.getByRole('menuitem', { name: 'Remove…' });
  expect(item).toHaveAttribute('aria-disabled', 'true');
  expect(item).toHaveAccessibleDescription(/Only possible in Mainframe on Studio Mac/);
});

it('says which worker didn’t answer and asks it again', async () => {
  local.trusted.mockRejectedValueOnce(new Error('down'));
  render(app());
  expect(await screen.findByTestId('trusted-devices-failed')).toHaveTextContent(
    'Couldn’t read the devices on this Mac',
  );
  await click('trusted-devices-retry');
  expect(await screen.findByTestId('trusted-device-local-key-laptop')).toBeVisible();
  expect(screen.queryByTestId('trusted-devices-failed')).toBeNull();
});
