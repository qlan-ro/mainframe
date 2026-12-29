import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AdapterInfo, Chat, LocalProviderStatus, ProviderQuota } from '@qlan-ro/mainframe-types';
import {
  createChatThreadState,
  reduceChatThreadState,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { beforeEach, expect, it, vi } from 'vitest';
import { getHost, resetHostForTesting, setHostForTesting } from '@/lib/host';
import { useAdaptersStore } from '@/store/adapters';
import { useQuotaStore } from '@/store/quota';
import { StoppedRow } from '../StoppedRow';

const requests = vi.hoisted(() => ({ continueChat: vi.fn(), waitForMe: vi.fn() }));
vi.mock('@/lib/api/chats', () => requests);

const setup = vi.hoisted(() => ({ signIn: vi.fn(), cancelSignIn: vi.fn(), list: vi.fn() }));
vi.mock('@qlan-ro/mainframe-client-core/api/provider-setup', () => ({ createProviderSetupApi: () => setup }));

const HOUR = 3_600_000;
const quota = (usedPercent: number): ProviderQuota => ({
  status: 'ok',
  session: { kind: 'session', usedPercent, resetsAt: Date.now() + HOUR } as ProviderQuota['session'],
  modelWindows: [],
  observedAt: Date.now(),
});

function show(stop: { resetsAt?: number; waitsForYou: boolean }, codexUsed?: number, over: Partial<Chat> = {}) {
  cleanup();
  useQuotaStore.setState({ byId: codexUsed === undefined ? {} : { codex: quota(codexUsed) } });
  const chat = { id: 'c1', adapterId: 'claude', stoppedBy: { by: 'limit', ...stop }, ...over } as Chat;
  render(<StoppedRow chat={chat} port={1} />);
}

beforeEach(() => {
  requests.continueChat.mockReset().mockResolvedValue(undefined);
  requests.waitForMe.mockReset().mockResolvedValue(undefined);
  const agents = ['claude', 'codex'].map((id) => [id, { id, installed: true, models: [] } as unknown as AdapterInfo]);
  useAdaptersStore.setState({ byId: Object.fromEntries(agents) as Record<string, AdapterInfo> });
});

it('says when it continues and lets the person turn that off', async () => {
  show({ resetsAt: Date.now() + HOUR, waitsForYou: false });
  expect(screen.getByRole('status')).toHaveTextContent(/^Limit reached\. Continues at \d/);
  expect(screen.queryByRole('button', { name: /Continue with/ })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Wait for me' }));
  expect(requests.waitForMe).toHaveBeenCalledWith(1, 'c1', true);
});

it('names the reset while it waits, and turns the automatic continue back on', async () => {
  show({ resetsAt: Date.now() + HOUR, waitsForYou: true });
  expect(screen.getByRole('status')).toHaveTextContent(/^Claude is at its limit until \d/);
  await userEvent.click(screen.getByRole('button', { name: 'Continue by itself' }));
  expect(requests.waitForMe).toHaveBeenCalledWith(1, 'c1', false);
});

it('continues on request once the limit has reset', async () => {
  show({ resetsAt: Date.now() - HOUR, waitsForYou: true });
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(requests.continueChat).toHaveBeenCalledWith(1, 'c1', undefined);
});

it('hands the chat to another agent only while that one has room', async () => {
  const stop = { resetsAt: Date.now() + HOUR, waitsForYou: false };
  show(stop, 100);
  expect(screen.queryByTestId('composer-limit-switch')).toBeNull();
  show(stop, 18, { temporary: true });
  expect(screen.queryByTestId('composer-limit-switch')).toBeNull();
  show(stop, 18);
  await userEvent.click(screen.getByRole('button', { name: 'Continue with Codex' }));
  await waitFor(() => expect(requests.continueChat).toHaveBeenCalledWith(1, 'c1', 'codex'));
});

const stopped = (stoppedBy: Chat['stoppedBy']) =>
  render(<StoppedRow chat={{ id: 'c1', adapterId: 'claude', stoppedBy } as Chat} port={1} />);

it('says when a restart cut the chat off, and continues it on request', async () => {
  stopped({ by: 'restart', at: Date.now() - 60_000 });
  expect(screen.getByRole('status')).toHaveTextContent(/^Cut off by a restart at \d/);
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(requests.continueChat).toHaveBeenCalledWith(1, 'c1');
});

const account = (over: Partial<LocalProviderStatus>) => ({ provider: 'claude', installed: true, ...over });
const signingIn = (state: string) => ({ run: { step: 'sign-in', state } }) as Partial<LocalProviderStatus>;

it('signs in from the row, then continues the chat by itself', async () => {
  const host = getHost();
  setHostForTesting({
    ...host,
    daemon: { ...host.daemon, port: async () => 1 },
    app: { ...host.app, getLocalProviderSetupToken: async () => 'token' },
  });
  setup.list.mockResolvedValue([account({ account: 'signed-out' })]);
  setup.signIn.mockResolvedValue(account({ account: 'signed-out', ...signingIn('running') }));
  stopped({ by: 'signedOut' });
  const button = await screen.findByRole('button', { name: 'Sign in' });
  expect(screen.getByRole('status')).toHaveTextContent('Continues once you sign in');
  setup.list.mockResolvedValue([account({ account: 'signed-in', ...signingIn('succeeded') })]);
  await userEvent.click(button);
  await waitFor(() => expect(requests.continueChat).toHaveBeenCalledTimes(1));
  expect(requests.continueChat).toHaveBeenCalledWith(1, 'c1');
  resetHostForTesting();
});

it('says where to sign in when this window can’t do it', async () => {
  setup.list.mockResolvedValue([account({ account: 'signed-out' })]);
  stopped({ by: 'signedOut' });
  await screen.findByText('Sign in to Claude in a terminal, then continue');
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(requests.continueChat).toHaveBeenCalledWith(1, 'c1');
});

it('follows the open chat when it starts to wait or goes on', () => {
  const chat = (stoppedBy?: Chat['stoppedBy']) => ({ id: 'c1', adapterId: 'claude', stoppedBy }) as Chat;
  let state = createChatThreadState('c1');
  for (const next of [chat({ by: 'limit', waitsForYou: false }), chat({ by: 'limit', waitsForYou: true }), chat()]) {
    state = reduceChatThreadState(state, { type: 'chat.config.updated', chat: next });
    expect(state.chatConfig?.stoppedBy).toEqual(next.stoppedBy);
  }
});
