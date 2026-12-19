import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import type { CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudWorkersApi } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { RegisterWorker } from '../RegisterWorker';

afterEach(cleanup);

const refuse = (status: number) => async () => ({ status, body: { code: 'x', error: 'raw detail' } });
const offline = async () => {
  throw new TypeError('Failed to fetch');
};

async function attempt(first: CloudTransport, restrict = false) {
  const registered = vi.fn();
  const transport = vi
    .fn<CloudTransport>()
    .mockImplementationOnce(first)
    .mockResolvedValue({ status: 200, body: { data: {} } });
  render(
    <RegisterWorker api={createCloudWorkersApi(transport, 'studio')} onClose={vi.fn()} onRegistered={registered} />,
  );
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Worker name'), 'Build server');
  await user.type(screen.getByLabelText('Public worker ID'), 'build-public');
  await user.click(screen.getByRole('button', { name: 'Register worker' }));
  const alert = (await screen.findByRole('alert')).textContent;
  if (restrict)
    await user.click(screen.getByRole('checkbox', { name: 'Give current and future project members access' }));
  await user.click(screen.getByRole('button', { name: 'Register worker' }));
  expect(registered).toHaveBeenCalledOnce();
  const ids = transport.mock.calls.map(([req]) => (req.body as { requestId: string }).requestId);
  return { alert, sameRequest: ids[0] === ids[1], bodies: transport.mock.calls.map(([req]) => req.body) };
}

it.each([
  ['an uncertain outcome replays the same request', offline, /Couldn’t confirm/, true],
  ['a server failure replays the same request', refuse(503), /Couldn’t confirm/, true],
  ['a permission refusal starts a new request', refuse(403), /no longer have permission/, false],
  [
    'a taken ID or changed project starts a new request',
    refuse(409),
    /already registered or the project changed/,
    false,
  ],
  ['an invalid registration starts a new request', refuse(422), /didn’t accept/, false],
])('%s', async (_name, first, message, sameRequest) => {
  const result = await attempt(first);
  expect(result.alert).toMatch(message);
  expect(result.alert).not.toMatch(/raw detail|Failed to fetch/);
  expect(result.sameRequest).toBe(sameRequest);
});

it('defaults to team access and starts a distinct owner-only request after correction', async () => {
  const result = await attempt(refuse(422), true);
  expect(result.bodies).toMatchObject([{ projectWide: true }, { projectWide: false }]);
  expect(result.sameRequest).toBe(false);
});
