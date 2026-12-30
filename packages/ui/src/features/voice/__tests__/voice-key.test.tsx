/** The OpenAI key reaches the worker only through the approval window. */
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CredentialRequestEnded, HostBridge } from '@qlan-ro/mainframe-types';
import { connect, credential, FakeWorker } from '@/features/credentials/__tests__/fake-worker';
import { getHost, resetHostForTesting, setHostForTesting } from '@/lib/host';
import { VoiceSetupDialog } from '../VoiceSetupDialog';
import { fakeChat } from './fake-chat';

let worker: FakeWorker;
let hasKey: boolean;

function open(options?: Parameters<typeof connect>[1]) {
  const app = connect(worker, options);
  const { credentialApproval } = getHost();
  setHostForTesting({
    credentialApproval,
    daemon: { port: async () => 1 },
    app: { getLocalVoiceToken: async () => 'voice-token' },
  } as unknown as HostBridge);
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
    url.endsWith('/api/voice/status')
      ? Promise.resolve(Response.json({ success: true, data: { hasKey } }))
      : worker.fetch(url, init),
  );
  render(<VoiceSetupDialog subject={fakeChat().subject} reason="first-use" />);
  return app;
}
const start = () => screen.getByTestId<HTMLButtonElement>('voice-setup-start');
const asked = () => worker.calls.filter((call) => call.method === 'POST').map((call) => call.body);

async function askForKey() {
  await userEvent.click(await screen.findByTestId('voice-key-enter'));
}

beforeEach(() => {
  worker = new FakeWorker();
  hasKey = false;
});
afterEach(() => {
  vi.unstubAllGlobals();
  resetHostForTesting();
});

it('asks for the key in the approval window and can start once it is approved', async () => {
  const app = open();
  await askForKey();
  await screen.findByTestId('voice-key-show-window');
  expect(asked()).toEqual([
    {
      change: {
        action: 'create',
        name: 'OpenAI voice',
        purpose: 'voice',
        hosts: ['api.openai.com'],
        access: 'read_write',
      },
    },
  ]);
  const { id } = worker.waiting[0]!;
  expect(app.open).toHaveBeenCalledExactlyOnceWith('local', id);
  expect(document.querySelector('input[type="password"]')).toBeNull();
  expect(start()).toHaveAttribute('aria-disabled', 'true');

  const end = (outcome: CredentialRequestEnded['outcome']) =>
    act(() => app.ended({ workerId: 'local', requestId: id, outcome }));
  end('closed');
  await userEvent.click(screen.getByTestId('voice-key-show-window'));
  expect(app.open).toHaveBeenCalledTimes(2);
  expect(start()).toHaveAttribute('aria-disabled', 'true');
  end('approved');
  expect(start()).toBeEnabled();
});

it('replaces the key there is', async () => {
  worker.credentials = [credential({ id: 'other' }), credential({ id: 'voice-1', purpose: 'voice' })];
  worker.refuse['POST /api/credentials/requests'] = 'voice_key_exists';
  open();
  const refuseOnce = worker.fetch;
  worker.fetch = async (url, init) => {
    const answer = await refuseOnce(url, init);
    if (init?.method === 'POST') worker.refuse = {};
    return answer;
  };
  await askForKey();
  await waitFor(() => expect(asked()).toHaveLength(2));
  expect(asked()[1]).toEqual({ change: { action: 'replace_value', credentialId: 'voice-1' } });
});

it.each<[CredentialRequestEnded['outcome'], RegExp]>([
  ['declined', /You declined/],
  ['expired', /Nobody answered/],
])('starts nothing after a request that was %s, and offers another', async (outcome, text) => {
  const app = open();
  await askForKey();
  await screen.findByTestId('voice-key-show-window');
  act(() => app.ended({ workerId: 'local', requestId: worker.waiting[0]!.id, outcome }));
  expect(screen.getByRole('status')).toHaveTextContent(text);
  expect(start()).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByTestId('voice-key-enter')).toHaveTextContent('Try again');
});

it.each([
  ['no key', []],
  ['the key from before', [credential({ id: 'voice-1', purpose: 'voice' })]],
])('notices a request that was declined outside the window, with %s', async (_name, saved) => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  worker.credentials = saved;
  open();
  await askForKey();
  await screen.findByTestId('voice-key-show-window');
  worker.end(worker.waiting[0]!.id, 'request_used');
  await act(() => vi.advanceTimersByTimeAsync(3100));
  vi.useRealTimers();
  expect(await screen.findByTestId('voice-key-enter')).toHaveTextContent('Try again');
  expect(start()).toHaveAttribute('aria-disabled', 'true');
});

it('asks for nothing while another key controls this computer', async () => {
  const app = open();
  app.check.mockRejectedValue({ code: 'other_key', message: '' });
  await askForKey();
  expect(await screen.findByRole('alert')).toHaveTextContent('Another key controls credentials on this Mac');
  expect(asked()).toEqual([]);
});

it.each<[string, (app: ReturnType<typeof open>) => void, boolean]>([
  ['has no approval window', () => {}, false],
  ['cannot approve on this system', (app) => app.check.mockRejectedValue({ code: 'mac_only', message: '' }), true],
])(
  'says where a key can be added when this app %s, and offers nothing that fails',
  async (_name, prepare, approval) => {
    const app = open({ approval });
    prepare(app);
    if (approval) await askForKey();
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('only be added in Mainframe on a Mac'));
    expect(screen.queryByTestId('voice-key-enter')).toBeNull();
    expect(start()).toHaveAttribute('aria-disabled', 'true');
    expect(asked()).toEqual([]);
  },
);
