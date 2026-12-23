import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { createCloudApi, type CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import { JoinProjectDialog } from '../index';
import { invitationUrl, memberProject, pendingLink } from './fixtures';

afterEach(cleanup);

type Answer = { status: number; body: unknown };
const ok = (data: unknown): Answer => ({ status: 200, body: { data } });
const refused = (status: number, code: string): Answer => ({ status, body: { code, error: 'Server text.' } });

function setup(answers: { preview?: Answer; accept?: Answer }) {
  const transport = vi.fn<CloudTransport>(async ({ path }) =>
    path.endsWith('/preview') ? (answers.preview ?? ok(pendingLink)) : (answers.accept ?? ok(memberProject)),
  );
  const close = vi.fn();
  const onJoined = vi.fn();
  render(<JoinProjectDialog api={createCloudApi(transport)} close={close} onJoined={onJoined} />);
  return { transport, close, onJoined, user: userEvent.setup() };
}

async function paste(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByTestId('cloud-team-join-link'), ` ${invitationUrl} `);
  await user.click(screen.getByTestId('cloud-team-join-submit'));
}

it('names the inviter and the project before anything is accepted, and keeps the secret out of the path', async () => {
  const { transport, close, onJoined, user } = setup({});
  await paste(user);
  expect(await screen.findByText('James invites you to Northwind.')).toBeVisible();
  expect(onJoined).not.toHaveBeenCalled();
  await user.click(screen.getByTestId('cloud-team-join-submit'));
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(onJoined).toHaveBeenCalledWith(memberProject);
  expect(transport.mock.calls.map(([request]) => request)).toEqual([
    { method: 'POST', path: '/v1/invitations/preview', body: { link: invitationUrl } },
    { method: 'POST', path: '/v1/invitations/accept', body: { link: invitationUrl } },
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

it('declines so the link stops working, without joining', async () => {
  const { transport, onJoined, close, user } = setup({});
  await paste(user);
  await user.click(await screen.findByTestId('cloud-team-join-decline'));
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(transport).toHaveBeenLastCalledWith({
    method: 'POST',
    path: '/v1/invitations/decline',
    body: { link: invitationUrl },
  });
  expect(onJoined).not.toHaveBeenCalled();
});
