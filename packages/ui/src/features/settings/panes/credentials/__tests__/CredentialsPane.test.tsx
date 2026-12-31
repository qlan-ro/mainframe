import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CredentialGrant, CredentialStatus } from '@qlan-ro/mainframe-types';
import { requestEnded, syncRequests } from '@/features/credentials/requests';
import { agentRequest, connect, credential, FakeWorker } from '@/features/credentials/__tests__/fake-worker';
import { resetHostForTesting } from '@/lib/host';
import { parseHosts } from '../CredentialForm';
import { CredentialsPane } from '../CredentialsPane';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';

beforeEach(() => void render(<ConfirmDialogHost />));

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

  it.each<[string, CredentialGrant, string]>([
    ['Website / Finch', grant, 'Read only in “Fix login”'],
    [
      'Every session',
      { ...grant, grantee: { kind: 'every_session', id: 'cred-1' }, duration: 'always', chatId: null },
      'Every sessionRead only',
    ],
  ])('shows and revokes access for %s', async (holder, access, scope) => {
    connect(worker);
    worker.grants = [access];
    show();
    expect(await screen.findByTestId('credentials-row-cred-1')).toHaveTextContent(`Used by ${holder}`);
    await choose('grants');
    const row = await screen.findByTestId('credentials-grant-grant-1');
    await waitFor(() => expect(row).toHaveTextContent(scope));
    fireEvent.click(within(row).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(screen.queryByTestId('credentials-grant-grant-1')).toBeNull());
    expect(worker.grants).toEqual([]);
  });

  it('lets a bot use a credential in every chat through a request of its own', async () => {
    const app = connect(worker);
    worker.grants = [grant];
    show();
    await choose('grants');
    expect(await screen.findByTestId('credentials-grants')).toHaveFocus();
    fireEvent.click(screen.getByTestId('credentials-grant-grant-1-always'));
    const row = await screen.findByTestId(/^credentials-request-/);
    expect(asked()).toEqual([
      {
        change: {
          action: 'grant',
          credentialId: 'cred-1',
          grantee: { kind: 'bot', id: 'bot-1' },
          access: 'read',
          duration: 'always',
        },
      },
    ]);
    expect(app.open).toHaveBeenCalledExactlyOnceWith('local', worker.waiting[0]!.id);
    expect(row).toHaveTextContent('Let Finch use “Staging API” in every chat');
    expect(screen.queryByTestId('credentials-grants')).toBeNull();
    expect(worker.grants).toEqual([grant]);
  });

  it('says why a bot could not be allowed in every chat', async () => {
    connect(worker);
    worker.grants = [grant];
    worker.refuse['POST /api/credentials/requests'] = 'too_many_requests';
    show();
    await choose('grants');
    fireEvent.click(await screen.findByTestId('credentials-grant-grant-1-always'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many requests are waiting');
    expect(screen.getByTestId('credentials-grants')).toBeVisible();
  });

  it.each<[string, CredentialGrant[], boolean]>([
    ['a project’s chat', [{ ...grant, grantee: { kind: 'project', id: 'project-1' } }], true],
    ['a bot that already may', [grant, { ...grant, id: 'grant-2', duration: 'always', chatId: null }], true],
    ['an app that cannot approve', [grant], false],
  ])('offers no use in every chat for %s', async (_who, grants, approval) => {
    connect(worker, { approval });
    worker.grants = grants;
    show();
    await choose('grants');
    expect(await screen.findByTestId('credentials-grant-grant-1')).toBeVisible();
    expect(screen.queryAllByTestId(/-always$/)).toEqual([]);
  });

  it('says that a keychain it could not reach may still hold the value', async () => {
    connect(worker);
    worker.refuse['DELETE /api/credentials/cred-1'] = 'keychain_unavailable';
    show();
    await choose('remove');
    fireEvent.click(await screen.findByTestId('credentials-remove-confirm'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The keychain on this Mac can’t be used. It may still hold a value, so remove this again once it works.',
    );
    expect(screen.getByTestId('credentials-remove-confirm')).toHaveTextContent('Try again');
    fireEvent.click(screen.getByTestId('credentials-remove-cancel'));
  });
});

it('names the chat when only one chat can use a credential', async () => {
  connect(worker);
  worker.grants = [{ ...grant, grantee: { kind: 'project', id: 'project-1' } }];
  show();
  expect(await screen.findByTestId('credentials-row-cred-1')).toHaveTextContent('Used by “Fix login”');
  await choose('grants');
  const row = await screen.findByTestId('credentials-grant-grant-1');
  expect(row).toHaveTextContent('“Fix login”Read only. A session in the project Website');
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

it('takes the host out of a pasted address and drops repeats', () => {
  expect(parseHosts('https://api.example.com/v1?x=1\n api.example.com, b.example.com:8443\n')).toEqual([
    'api.example.com',
    'b.example.com:8443',
  ]);
});
