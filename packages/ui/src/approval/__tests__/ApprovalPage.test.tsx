import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApprovalView } from '@/lib/tauri/approval-window';
import { ApprovalPage } from '../ApprovalPage';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ invoke }));

type Request = ApprovalView['request'];

const NOW = Date.parse('2026-01-01T12:00:00Z');
const credential = {
  id: 'cred-1',
  name: 'Büro API',
  previousName: null,
  purpose: 'agent' as const,
  hosts: ['api.example.com'],
  access: 'read_write' as const,
};
const view = (request: Partial<Request>, rest: Partial<ApprovalView> = {}): ApprovalView => ({
  worker: { name: 'This Mac', host: null },
  request: {
    id: 'req-1',
    nonce: '00',
    expiresAt: NOW + 60_000,
    workerId: 'worker-1',
    action: 'create',
    credential,
    value: 'none',
    valueFrom: null,
    storage: null,
    grant: null,
    newPublicKey: null,
    ...request,
  },
  before: null,
  chatTitle: null,
  newKeyId: null,
  ...rest,
});
const grant: NonNullable<Request['grant']> = {
  grantee: { kind: 'bot', id: 'bot-1' },
  granteeName: 'Finch',
  projectId: 'project-1',
  projectName: 'Website',
  access: 'read',
  duration: 'chat',
  chatId: 'chat-1',
  delegated: false,
};

let answers: Record<string, () => unknown>;
const calls = (name: string) =>
  invoke.mock.calls.filter(([command]) => command === `plugin:credential-approval|${name}`);

async function open(shown: ApprovalView) {
  answers = { show: () => shown };
  render(<ApprovalPage />);
  await act(() => vi.advanceTimersByTimeAsync(0));
}
const approve = () => screen.getByTestId<HTMLButtonElement>('approval-approve');
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  invoke.mockReset().mockImplementation(async (command: string) => answers[command.split('|')[1]!]?.());
});
afterEach(() => vi.useRealTimers());

describe('approval page', () => {
  it.each([
    ['Allow once', false],
    ['Allow in every session', true],
  ] as const)('opens the session without answering, then chooses %s', async (label, every) => {
    await open(
      view({ action: 'grant', grant: { ...grant, duration: 'once', send: 'DELETE https://api.example.com/items/1' } }),
    );
    expect(screen.getByTestId('approval-address')).toHaveTextContent(/^DELETE https:\/\/api\.example\.com\/items\/1$/);
    expect(screen.getByText(/Query values, headers and the request body/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Open session' }));
    expect(calls('open_session')).toHaveLength(1);
    expect(calls('approve')).toHaveLength(0);
    const button = screen.getByRole('button', { name: label });
    expect(button).toBeDisabled();
    await wait(1500);
    fireEvent.click(button);
    await wait(0);
    expect(calls('approve')[0]?.[1]).toEqual({
      requestId: 'req-1',
      value: null,
      ...(every ? { everySession: true } : {}),
    });
  });

  it.each([
    ['a long address goes on', 'x'.repeat(400), true],
    ['nothing about a short one', '1', false],
  ])('says that %s', async (_name, item, said) => {
    const send = 'DELETE https://api.example.com/items/' + item;
    await open(view({ action: 'grant', grant: { ...grant, duration: 'once', send } }));
    expect(screen.queryByText('Long address. Scroll to read all of it.') !== null).toBe(said);
  });

  it('offers Approve only after a moment, and never as the focused control', async () => {
    await open(view({ action: 'grant', grant }));
    expect(approve().disabled).toBe(true);
    expect(document.activeElement).toBe(document.body);
    await wait(1500);
    expect(approve().disabled).toBe(false);
    expect(document.activeElement).toBe(document.body);
    fireEvent.click(approve());
    await wait(0);
    expect(calls('approve')).toEqual([[expect.any(String), { requestId: 'req-1', value: null }]]);
  });

  it('sends the typed value once, keeps it for a retry and clears it after the end', async () => {
    await open(view({ value: 'with_approval', storage: 'keychain' }));
    await wait(1500);
    expect(approve().disabled).toBe(true);
    const field = screen.getByTestId<HTMLInputElement>('approval-value');
    fireEvent.input(field, { target: { value: ' s3cret ' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(calls('approve')).toEqual([]);

    answers.approve = () => Promise.reject({ code: 'keychain_locked', final: false });
    fireEvent.click(approve());
    await wait(0);
    expect(calls('approve')[0]![1]).toEqual({ requestId: 'req-1', value: 's3cret' });
    expect(screen.getByTestId('approval-problem').textContent).toContain('keychain on this Mac is locked');
    expect(field.value).toBe(' s3cret ');

    answers.approve = () => Promise.reject({ code: 'request_stale', final: true });
    fireEvent.click(approve());
    await wait(0);
    expect(screen.getByRole('alert').textContent).toContain('Something changed');
    expect(field.value).toBe('');
    expect(screen.queryByTestId('approval-approve')).toBeNull();
  });

  it('stops offering a request that expires while it is open', async () => {
    await open(view({ action: 'grant', grant }));
    await wait(60_000);
    expect(screen.getByRole('alert').textContent).toContain('expired');
    expect(screen.queryByTestId('approval-approve')).toBeNull();
  });

  it('declines on request and only closes on Escape', async () => {
    await open(view({ action: 'grant', grant }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(calls('dismiss')).toHaveLength(1);
    expect(calls('decline')).toHaveLength(0);
    fireEvent.click(screen.getByTestId('approval-decline'));
    await wait(0);
    expect(calls('decline')[0]![1]).toEqual({ requestId: 'req-1' });
  });

  it.each<[string, ApprovalView, string, string[]]>([
    [
      'a value from another device',
      view({
        action: 'replace_value',
        value: 'held',
        valueFrom: { deviceId: 'd', deviceName: 'Phone' },
        storage: 'keychain',
      }),
      'approval-request',
      ['Did you just send this from “Phone”?', 'keeps access and gets the new value'],
    ],
    [
      'an unencrypted file',
      view({ value: 'with_approval', storage: 'plaintext' }),
      'approval-warning-plaintext',
      ['without encryption'],
    ],
    [
      'a delegated chat',
      view({ action: 'grant', grant: { ...grant, delegated: true } }, { chatTitle: 'Fix login' }),
      'approval-request',
      ['Another session assigned this task', '“Fix login”', 'chat-1', 'Website'],
    ],
    [
      'the old and the new rules',
      view(
        { action: 'change_rules', credential: { ...credential, hosts: ['new.example.com'] } },
        { before: { hosts: ['old.example.com'], access: 'read' } },
      ),
      'approval-request',
      ['Read only', 'old.example.com', 'Read and write', 'new.example.comnew'],
    ],
    [
      'both names of a rename',
      view({ action: 'rename', credential: { ...credential, previousName: 'Old API' } }),
      'approval-title',
      ['“Old API”', '“Büro API”'],
    ],
    [
      'a remote worker with its address',
      view({ action: 'grant', grant }, { worker: { name: 'Studio', host: 'studio.example.com' } }),
      'approval-worker',
      ['Studio', 'studio.example.com'],
    ],
  ])('shows %s', async (_case, shown, testId, texts) => {
    await open(shown);
    for (const text of texts) expect(screen.getByTestId(testId).textContent).toContain(text);
  });

  it.each<['keychain' | 'plaintext', boolean]>([
    ['keychain', true],
    ['plaintext', false],
  ])('promises that no agent sees a value kept in: %s', async (storage, promised) => {
    await open(view({ value: 'with_approval', storage }));
    expect(screen.queryAllByText(/No agent sees it/)).toHaveLength(promised ? 1 : 0);
  });

  it('shows a name as text, cuts a long one and has it in full under the ids', async () => {
    const name = `<b>approve</b> ${'x'.repeat(200)}`;
    await open(view({ action: 'grant', grant: { ...grant, granteeName: name } }));
    const title = screen.getByTestId('approval-title');
    expect(title.querySelector('b')).toBeNull();
    expect(title.textContent).toContain('<b>approve</b>');
    expect(title.textContent).not.toContain(name);
    expect(screen.getByTestId('approval-ids').textContent).toContain(name);
  });

  it('says so when no request is open', async () => {
    answers = { show: () => Promise.reject({ code: 'not_open', final: true }) };
    render(<ApprovalPage />);
    await wait(0);
    expect(screen.getByRole('alert').textContent).toContain('Nothing to approve');
  });
});
