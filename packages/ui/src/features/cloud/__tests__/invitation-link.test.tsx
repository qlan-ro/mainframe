import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { createCloudApi, type CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { mfToast } from '@/lib/toast';
import { useCloudAccount } from '../account';
import { InvitationLinkHost } from '../InvitationLinkHost';

vi.mock('@/features/cloud/account', async (original) => ({
  ...(await original<typeof import('@/features/cloud/account')>()),
  cloudConfigured: () => true,
}));

const visited = vi.hoisted(() => vi.fn());
vi.mock('../use-visit-shared-project', () => ({ useVisitSharedProject: () => visited }));

const CLOUD_LINK = 'mainframe://invite#' + 'a'.repeat(43);
const LINK = CLOUD_LINK + '.' + 'b'.repeat(43);
const device = {
  identity: vi.fn(),
  invite: vi.fn(),
  accept: vi.fn(async () => ({ publicKey: 'my-key', proof: 'my-proof' })),
  forget: vi.fn(),
};
const invitation = { projectName: 'Field notes', inviterName: 'Rae', expiresAt: '2027-01-01T00:00:00Z' };
const project = { id: 'notes', name: 'Field notes', membershipId: 'm1', role: 'member' };

function signIn() {
  const transport = vi.fn<CloudTransport>(async ({ path }) => ({
    status: 200,
    body: { data: path.endsWith('/preview') ? invitation : project },
  }));
  const account = {
    profile: { id: 'u1', name: 'Me' },
    api: createCloudApi(transport, device),
    signal: new AbortController().signal,
    transport,
  };
  act(() => useCloudAccount.setState({ account, restoring: false }));
  return transport;
}

/** The system hands the app one link; `open` does it while the app runs. */
function opened(...waiting: string[]) {
  const host = new FakeHostBridge();
  let notify = () => {};
  host.links = {
    take: async () => waiting.shift() ?? null,
    onOpened: async (callback) => {
      notify = callback;
      return () => {};
    },
  };
  setHostForTesting(host);
  render(<InvitationLinkHost />);
  return async (link: string) => {
    waiting.push(link);
    await act(async () => notify());
  };
}

afterEach(() => {
  cleanup();
  useCloudAccount.setState({ account: null, restoring: false });
  resetHostForTesting();
});

it('shows who invites the person and joins only when they say so', async () => {
  const transport = signIn();
  const open = opened();
  await open(LINK);
  expect(await screen.findByText('Rae invites you to Field notes.')).toBeVisible();
  expect(transport.mock.calls.map(([r]) => r.path)).toEqual(['/v1/invitations/preview']);
  expect(transport.mock.lastCall?.[0].body).toEqual({ link: CLOUD_LINK });
  const said = vi.spyOn(mfToast, 'success').mockReturnValue();
  await userEvent.click(screen.getByRole('button', { name: 'Join project' }));
  expect(said).toHaveBeenCalledExactlyOnceWith('You joined Field notes.');
  expect(visited).toHaveBeenCalledWith(expect.anything(), project);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('keeps the link that started the app until the session is restored, then through a sign-in', async () => {
  useCloudAccount.setState({ account: null, restoring: true });
  opened(LINK);
  await act(async () => {});
  expect(screen.queryByRole('dialog')).toBeNull();
  act(() => useCloudAccount.setState({ restoring: false }));
  expect(screen.getByRole('dialog', { name: 'Sign in to Mainframe Cloud' })).toBeVisible();
  signIn();
  expect(await screen.findByRole('dialog', { name: 'Join Field notes?' })).toBeVisible();
});
