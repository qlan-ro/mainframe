import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AdapterInfo, Chat, ProviderQuota } from '@qlan-ro/mainframe-types';
import {
  createChatThreadState,
  reduceChatThreadState,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { beforeEach, expect, it, vi } from 'vitest';
import { useAdaptersStore } from '@/store/adapters';
import { useQuotaStore } from '@/store/quota';
import { LimitRow } from '../LimitRow';

const requests = vi.hoisted(() => ({ continueChat: vi.fn(), waitForMe: vi.fn() }));
vi.mock('@/lib/api/chats', () => requests);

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
  render(<LimitRow chat={chat} port={1} />);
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

it('follows the open chat when it starts to wait or goes on', () => {
  const chat = (stoppedBy?: Chat['stoppedBy']) => ({ id: 'c1', adapterId: 'claude', stoppedBy }) as Chat;
  let state = createChatThreadState('c1');
  for (const next of [chat({ by: 'limit', waitsForYou: false }), chat({ by: 'limit', waitsForYou: true }), chat()]) {
    state = reduceChatThreadState(state, { type: 'chat.config.updated', chat: next });
    expect(state.chatConfig?.stoppedBy).toEqual(next.stoppedBy);
  }
});
