import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CredentialGrant, CredentialStatus } from '@qlan-ro/mainframe-types';
import { requestEnded, syncRequests } from '@/features/credentials/requests';
import { agentRequest, connect, credential, FakeWorker } from '@/features/credentials/__tests__/fake-worker';
import { resetHostForTesting } from '@/lib/host';
import { parseHosts } from '../CredentialForm';
import { CredentialsPane } from '../CredentialsPane';

const grant: CredentialGrant = {
  id: 'grant-1',
  credentialId: 'cred-1',
  grantee: { kind: 'bot', id: 'bot-1' },
  access: 'read',
  duration: 'chat',
  chatId: 'chat-1',
  createdAt: '',
};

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
const asked = () => worker.calls.filter((call) => call.method === 'POST').map((call) => call.body);

async function choose(action: string) {
  const user = userEvent.setup();
  await user.click(await screen.findByTestId('credentials-row-cred-1-menu'));
  await user.click(await screen.findByTestId(`credentials-row-cred-1-${action}`));
}

async function add(hosts = 'api.example.com') {
  fireEvent.click(await screen.findByTestId('credentials-add'));
  fireEvent.change(screen.getByTestId('credentials-name'), { target: { value: 'New API' } });
  fireEvent.change(screen.getByTestId('credentials-hosts'), { target: { value: hosts } });
  fireEvent.click(screen.getByTestId('credentials-form-submit'));
}

describe('changes', () => {
  it('asks for a new credential without a value, opens the window for it and shows the result', async () => {
    const app = connect(worker);
    show();
    await add('https://api.example.com/v1\nfiles.example.com:8443');
    const row = await screen.findByTestId(/^credentials-request-/);
    expect(asked()).toEqual([
      {
        change: {
          action: 'create',
          name: 'New API',
          purpose: 'agent',
          hosts: ['api.example.com', 'files.example.com:8443'],
          access: 'read',
        },
      },
    ]);
    const { id } = worker.waiting[0]!;
    expect(app.open).toHaveBeenCalledExactlyOnceWith('local', id);
    expect(row).toHaveTextContent('Add “New API”');
    expect(document.querySelector('input[type="password"]')).toBeNull();

    worker.end(id, 'request_used');
    worker.credentials.push(credential({ id: 'cred-2', name: 'New API' }));
    act(() => requestEnded({ workerId: 'local', requestId: id, outcome: 'approved' }));
    expect(await screen.findByTestId('credentials-row-cred-2')).toHaveTextContent('Nobody can use it yet');
    expect(screen.getByTestId(`credentials-request-${id}`)).toHaveTextContent('Approved');
  });

  it.each([
    ['rename', 'credentials-name', 'Other', { action: 'rename', credentialId: 'cred-1', name: 'Other' }],
    [
      'rules',
      'credentials-hosts',
      'b.example.com',
      { action: 'change_rules', credentialId: 'cred-1', hosts: ['b.example.com'], access: 'read' },
    ],
  ])('%s asks for exactly that change', async (action, field, value, change) => {
    connect(worker);
    show();
    await choose(action);
    fireEvent.change(await screen.findByTestId(field), { target: { value } });
    fireEvent.click(screen.getByTestId('credentials-form-submit'));
    await waitFor(() => expect(asked()).toEqual([{ change }]));
  });

  it('replaces a value through a request that carries none', async () => {
    const app = connect(worker);
    show();
    await choose('value');
    await waitFor(() => expect(app.open).toHaveBeenCalled());
    expect(asked()).toEqual([{ change: { action: 'replace_value', credentialId: 'cred-1' } }]);
  });

  it.each([
    ['too_many_requests', 'Too many requests are waiting'],
    ['name_taken', 'Another credential has this name'],
    ['invalid_hosts', 'Enter exact host names'],
  ])('keeps the form open when the worker answers %s', async (code, text) => {
    const app = connect(worker);
    worker.refuse['POST /api/credentials/requests'] = code;
    show();
    await add();
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.getByTestId('credentials-hosts')).toHaveValue('api.example.com');
    expect(app.open).not.toHaveBeenCalled();
  });

  it('removes a credential only after confirming', async () => {
    connect(worker);
    show();
    await choose('remove');
    expect(worker.credentials).toHaveLength(1);
    fireEvent.click(await screen.findByTestId('credentials-remove-confirm'));
    expect(await screen.findByTestId('credentials-empty')).toBeVisible();
    expect(worker.credentials).toEqual([]);
  });

  it('shows who can use a credential and removes that', async () => {
    connect(worker);
    worker.grants = [grant];
    show();
    expect(await screen.findByTestId('credentials-row-cred-1')).toHaveTextContent('Used by Finch');
    await choose('grants');
    const row = await screen.findByTestId('credentials-grant-grant-1');
    await waitFor(() => expect(row).toHaveTextContent('Read only in “Fix login”'));
    fireEvent.click(within(row).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(screen.queryByTestId('credentials-grant-grant-1')).toBeNull());
    expect(worker.grants).toEqual([]);
  });
});

it('names the chat when only one chat can use a credential', async () => {
  connect(worker);
  worker.grants = [{ ...grant, grantee: { kind: 'project', id: 'project-1' } }];
  show();
  expect(await screen.findByTestId('credentials-row-cred-1')).toHaveTextContent('Used by “Fix login”');
  await choose('grants');
  const row = await screen.findByTestId('credentials-grant-grant-1');
  expect(row).toHaveTextContent('“Fix login”Read only. A chat in the project Website');
});

it.each<[string, Partial<CredentialStatus>, boolean]>([
  ['a keychain', {}, true],
  ['a file', { storage: 'plaintext', plaintextAllowed: true }, false],
])('promises that no agent sees a value only for one in a keychain: %s', async (_where, status, promised) => {
  connect(worker);
  worker.status = { ...worker.status, ...status };
  show();
  fireEvent.click(await screen.findByTestId('credentials-add'));
  expect(screen.queryAllByText(/without seeing them|No agent sees it/)).toHaveLength(promised ? 2 : 0);
});

describe('requests', () => {
  it('lists one from an agent, and says why the window did not open', async () => {
    const app = connect(worker);
    worker.waiting = [agentRequest()];
    app.open.mockRejectedValue({ code: 'already_open', message: '' });
    show();
    fireEvent.click(await screen.findByTestId('credentials-review-req-agent'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Another request is open');
  });

  it.each([
    [
      'declined here',
      async () => void fireEvent.click(screen.getByTestId('credentials-decline-req-agent')),
      'Declined',
    ],
    [
      'expired',
      async () => {
        worker.end('req-agent', 'request_expired');
        await syncRequests();
      },
      'Expired',
    ],
  ])('shows one that was %s', async (_how, end, label) => {
    connect(worker);
    worker.waiting = [agentRequest()];
    show();
    await screen.findByTestId('credentials-review-req-agent');
    await act(end);
    const row = () => screen.getByTestId('credentials-request-req-agent');
    await waitFor(() => expect(row()).toHaveTextContent(label));
    expect(row()).toHaveTextContent('Nothing was changed');
    expect(within(row()).queryByRole('button')).toBeNull();
  });
});

describe('a worker that can’t be used as it is', () => {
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
    expect(screen.getByTestId('credentials-add')).toBeDisabled();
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
});

it('takes the host out of a pasted address and drops repeats', () => {
  expect(parseHosts('https://api.example.com/v1?x=1\n api.example.com, b.example.com:8443\n')).toEqual([
    'api.example.com',
    'b.example.com:8443',
  ]);
});
