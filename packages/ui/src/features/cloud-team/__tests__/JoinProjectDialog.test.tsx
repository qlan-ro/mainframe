import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { createCloudApi, type CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { mfToast } from '@/lib/toast';
import { relayDevice } from '../../cloud/relay-device';
import { JoinProjectDialog } from '../JoinProjectDialog';
import { cloudLink, invitationUrl, memberProject, pendingLink } from './fixtures';

afterEach(() => {
  cleanup();
  resetHostForTesting();
  vi.unstubAllGlobals();
});

type Answer = { status: number; body: unknown };
const ok = (data: unknown): Answer => ({ status: 200, body: { data } });
const refused = (status: number, code: string): Answer => ({ status, body: { code, error: 'Server text.' } });

function setup(answers: { preview?: Answer; accept?: Answer }) {
  const device = {
    identity: vi.fn(),
    invite: vi.fn(),
    accept: vi.fn(async () => ({ publicKey: 'my-key', proof: 'my-proof' })),
    forget: vi.fn(),
  };
  const transport = vi.fn<CloudTransport>(async ({ path }) =>
    path.endsWith('/preview') ? (answers.preview ?? ok(pendingLink)) : (answers.accept ?? ok(memberProject)),
  );
  const close = vi.fn();
  const onJoined = vi.fn();
  render(<JoinProjectDialog api={createCloudApi(transport, device)} close={close} onJoined={onJoined} />);
  return { transport, device, close, onJoined, user: userEvent.setup() };
}

async function paste(user: ReturnType<typeof userEvent.setup>, link = invitationUrl) {
  await user.type(screen.getByTestId('cloud-team-join-link'), ` ${link} `);
  await user.click(screen.getByTestId('cloud-team-join-submit'));
}

it('names the inviter and the project before anything is accepted, and tells Cloud only its part of the link', async () => {
  const { transport, close, onJoined, user } = setup({});
  await paste(user);
  expect(await screen.findByText('James invites you to Northwind.')).toBeVisible();
  expect(onJoined).not.toHaveBeenCalled();
  await user.click(screen.getByTestId('cloud-team-join-submit'));
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(onJoined).toHaveBeenCalledWith(memberProject);
  expect(transport.mock.calls.map(([request]) => request)).toEqual([
    { method: 'POST', path: '/v1/invitations/preview', body: { link: cloudLink } },
    { method: 'POST', path: '/v1/invitations/preview', body: { link: cloudLink } },
    {
      method: 'POST',
      path: '/v1/invitations/accept',
      body: { link: cloudLink, publicKey: 'my-key', proof: 'my-proof' },
    },
  ]);
});

it.each([
  ['expired', refused(410, 'invitation_expired'), /has expired.*Ask the project’s owner for a new one/],
  ['already used', refused(410, 'invitation_used'), /already used.*Ask the project’s owner for a new one/],
  ['withdrawn', refused(410, 'invitation_revoked'), /withdrawn.*Ask the project’s owner for a new one/],
  ['mistyped', refused(404, 'invitation_not_found'), /isn’t a working invitation link/],
])('explains an %s link and lets the person paste another', async (_, preview, message) => {
  const { transport, user } = setup({ preview });
  await paste(user);
  expect(await screen.findByTestId('cloud-team-join-error')).toHaveTextContent(message);
  transport.mockResolvedValue(ok(pendingLink));
  await user.clear(screen.getByTestId('cloud-team-join-link'));
  expect(screen.queryByTestId('cloud-team-join-error')).toBeNull();
  await paste(user);
  expect(await screen.findByText('James invites you to Northwind.')).toBeVisible();
});

it.each([
  ['someone else used the link after the preview', 'invitation_used', /already used.*Ask James for a new one/],
  ['the link predates the end of their membership', 'membership_ended', /before your access.*Ask James for a new one/],
])('joins nothing when %s', async (_, code, message) => {
  const { onJoined, close, user } = setup({ accept: refused(410, code) });
  await paste(user);
  await screen.findByText('James invites you to Northwind.');
  await user.click(screen.getByTestId('cloud-team-join-submit'));
  expect(await screen.findByTestId('cloud-team-join-error')).toHaveTextContent(message);
  expect(onJoined).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
});

it('joins nothing when the inviter’s computer is not the one the link names', async () => {
  const { transport, device, onJoined, close, user } = setup({});
  setHostForTesting(new FakeHostBridge({ daemon: { port: 38001 } }));
  vi.stubGlobal('fetch', async () => Response.json({ success: false, error: 'No match.' }, { status: 422 }));
  device.accept.mockImplementation(relayDevice.accept as never);
  await paste(user);
  await screen.findByText('James invites you to Northwind.');
  await user.click(screen.getByTestId('cloud-team-join-submit'));
  expect(await screen.findByTestId('cloud-team-join-error')).toHaveTextContent(/you haven’t joined.*Ask James/);
  expect(transport.mock.calls.map(([request]) => request.path)).not.toContain('/v1/invitations/accept');
  expect(onJoined).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
});

it('asks for the whole link when the part Cloud never sees is missing', async () => {
  const { transport, user } = setup({});
  await paste(user, cloudLink);
  expect(await screen.findByTestId('cloud-team-join-error')).toHaveTextContent(/complete invitation link/);
  expect(transport).not.toHaveBeenCalled();
});

it('declines so the link stops working, says so, and does not join', async () => {
  const said = vi.spyOn(mfToast, 'info').mockImplementation(() => '');
  const { transport, onJoined, close, user } = setup({});
  await paste(user);
  await user.click(await screen.findByTestId('cloud-team-join-decline'));
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(transport).toHaveBeenLastCalledWith({
    method: 'POST',
    path: '/v1/invitations/decline',
    body: { link: cloudLink },
  });
  expect(said).toHaveBeenCalledExactlyOnceWith('Invitation to Northwind declined');
  expect(onJoined).not.toHaveBeenCalled();
});

it('leaves the link working when the person only says not now', async () => {
  const { transport, onJoined, close, user } = setup({});
  await paste(user);
  await user.click(await screen.findByRole('button', { name: 'Not now' }));
  expect(close).toHaveBeenCalled();
  expect(transport.mock.calls.map(([request]) => request.path)).not.toContain('/v1/invitations/decline');
  expect(onJoined).not.toHaveBeenCalled();
});
