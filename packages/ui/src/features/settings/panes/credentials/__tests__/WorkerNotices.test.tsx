/** Workers whose credentials can’t be used or changed as they are, and what the page says to do. */
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CredentialStatus } from '@qlan-ro/mainframe-types';
import { agentRequest, connect, credential, FakeWorker } from '@/features/credentials/__tests__/fake-worker';
import { resetHostForTesting } from '@/lib/host';
import { CredentialsPane } from '../CredentialsPane';

let worker: FakeWorker;
beforeEach(() => {
  worker = new FakeWorker();
  worker.credentials = [credential()];
});
afterEach(() => {
  vi.unstubAllGlobals();
  resetHostForTesting();
});

const show = () => render(<CredentialsPane port={1} />);

it('shows nothing and asks nothing while another key controls it', async () => {
  const app = connect(worker);
  app.check.mockRejectedValueOnce({ code: 'other_key', message: '' });
  show();
  expect(await screen.findByTestId('credentials-other-key')).toHaveTextContent('reset-credential-signing-key');
  expect(worker.calls).toEqual([]);
  fireEvent.click(screen.getByTestId('credentials-check-again'));
  expect(await screen.findByTestId('credentials-row-cred-1')).toBeVisible();
});

it.each<[string, Partial<CredentialStatus>, string]>([
  ['its keychain is locked', { storage: 'locked' }, 'credentials-locked'],
  ['a Mac’s keychain is off', { storage: 'unavailable' }, 'credentials-no-keychain'],
  ['it has no keychain', { storage: 'unavailable', plaintextAllowed: true }, 'credentials-offer-plaintext'],
])('adds nothing while %s', async (_case, status, notice) => {
  connect(worker);
  worker.status = { ...worker.status, ...status };
  show();
  expect(await screen.findByTestId(notice)).toBeVisible();
  expect(screen.getByTestId('credentials-add')).toHaveAttribute('aria-disabled', 'true');
});

it('saves in a file without encryption only once that is chosen, and then says so', async () => {
  connect(worker);
  worker.status = { ...worker.status, storage: 'unavailable', plaintextAllowed: true };
  show();
  fireEvent.click(await screen.findByTestId('credentials-accept-plaintext'));
  expect(await screen.findByTestId('credentials-plaintext')).toHaveTextContent('not encrypted');
  expect(screen.getByTestId('credentials-add')).toBeEnabled();
  fireEvent.click(screen.getByTestId('credentials-stop-plaintext'));
  expect(await screen.findByTestId('credentials-offer-plaintext')).toBeVisible();
});

it('can be looked at and cleaned up, but not changed, without the approval window', async () => {
  connect(worker, { approval: false });
  show();
  expect(await screen.findByTestId('credentials-cannot-approve')).toHaveTextContent('Mainframe on a Mac');
  expect(screen.queryByTestId('credentials-add')).toBeNull();
  await userEvent.setup().click(screen.getByTestId('credentials-row-cred-1-menu'));
  expect((await screen.findAllByRole('menuitem')).map((item) => item.textContent)).toEqual([
    'Who can use it…',
    'Remove…',
  ]);
});

it('explains the reset where a worker added over SSH keeps its data', async () => {
  const app = connect(worker, { id: 'ssh:box' });
  app.check.mockRejectedValueOnce({ code: 'other_key', message: '' });
  show();
  const steps = await screen.findByTestId('credentials-other-key');
  expect(steps).toHaveTextContent('~/.mainframe-personal-worker/data');
  expect(steps).toHaveTextContent('systemctl --user restart mainframe-personal-worker-daemon');
  expect(steps).not.toHaveTextContent(/Quit Mainframe|~\/\.mainframe(?!-)/);
});

it('offers no reset for a second Mac with a key of its own, and says where its requests are approved', async () => {
  const app = connect(worker, { id: 'studio' });
  app.check.mockRejectedValue({ code: 'other_key', message: '' });
  worker.waiting = [agentRequest()];
  show();
  expect(await screen.findByTestId('credentials-cannot-approve')).toHaveTextContent(
    'Studio are approved in Mainframe on that Mac.',
  );
  expect(screen.getByTestId('credentials-row-cred-1')).toBeVisible();
  expect(screen.getByTestId('credentials-request-req-agent')).toHaveTextContent('Approve this on Studio.');
  expect(screen.queryByTestId('credentials-review-req-agent')).toBeNull();
  expect(screen.queryByText('reset-credential-signing-key')).toBeNull();
});

it('still explains the reset of a server under another key', async () => {
  const app = connect(worker, { id: 'box' });
  app.check.mockRejectedValue({ code: 'other_key', message: '' });
  worker.status = { ...worker.status, plaintextAllowed: true };
  show();
  expect(await screen.findByTestId('credentials-other-key')).toHaveTextContent('reset-credential-signing-key');
});

it.each([
  ['a Mac', false, 'approved in Mainframe on that Mac', 'MAINFRAME_STRICT_AUTH'],
  ['a server', true, 'MAINFRAME_STRICT_AUTH=1', 'approved in Mainframe on that Mac'],
])('says how changes on %s can be approved', async (_what, plaintextAllowed, says, not) => {
  const app = connect(worker, { id: 'studio' });
  app.check.mockRejectedValue({ code: 'app_token_required', message: '' });
  worker.status = { ...worker.status, plaintextAllowed };
  show();
  const notice = await screen.findByTestId('credentials-cannot-approve');
  expect(notice).toHaveTextContent(says);
  expect(notice).not.toHaveTextContent(not);
});

it('does not tell the owner of a worker added over SSH to set up a keychain', async () => {
  connect(worker, { id: 'ssh:box' });
  worker.status = { ...worker.status, storage: 'unavailable', plaintextAllowed: true };
  show();
  const offer = await screen.findByTestId('credentials-offer-plaintext');
  expect(offer).toHaveTextContent('added over SSH');
  expect(offer).not.toHaveTextContent(/Set up a keychain|Studio has no keychain/);
});

it('says so when it is offline and loads after a retry', async () => {
  connect(worker, { id: 'studio' });
  worker.offline = true;
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent('Studio didn’t answer');
  worker.offline = false;
  fireEvent.click(screen.getByTestId('credentials-retry'));
  expect(await screen.findByTestId('credentials-row-cred-1')).toBeVisible();
});

it('explains a project worker and asks it nothing', () => {
  const app = connect(worker, { id: 'workspace:one' });
  show();
  expect(screen.getByTestId('credentials-project-worker')).toBeVisible();
  expect(app.check).not.toHaveBeenCalled();
  expect(worker.calls).toEqual([]);
});
