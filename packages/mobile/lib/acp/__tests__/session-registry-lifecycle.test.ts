import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { FakeSessionClient } from './session-kit';
const shared = vi.hoisted(() => ({ client: null as unknown }));
vi.mock('../clients', () => ({ getAcpClient: () => shared.client }));
import { attachChatSession, detachChatSession, disposeChatSessions } from '../sessions';

beforeEach(() => disposeChatSessions());
afterEach(() => disposeChatSessions());

function clientWithPendingConnect() {
  const release: Array<() => void> = [];
  const client = Object.assign(new FakeSessionClient(), {
    ensureConnected: vi.fn(() => new Promise<void>((resolve) => release.push(resolve))),
  });
  shared.client = client;
  return { client, release };
}

it('does not recreate a session after its screen detached during connection', async () => {
  const { client, release } = clientWithPendingConnect();
  const attach = attachChatSession('chat', 'claude');
  detachChatSession('chat');
  release[0]!();
  await attach;
  expect(client.resume).not.toHaveBeenCalled();
  expect(client.listenerCount).toBe(0);
});

it('only the newest same-chat navigation intent may resume', async () => {
  const { client, release } = clientWithPendingConnect();
  const old = attachChatSession('chat', 'claude');
  detachChatSession('chat');
  const fresh = attachChatSession('chat', 'claude');
  release[0]!();
  await old;
  expect(client.resume).not.toHaveBeenCalled();
  release[1]!();
  await fresh;
  expect(client.resume).toHaveBeenCalledOnce();
});

it('invalidates all pending intents on a server switch', async () => {
  const { client, release } = clientWithPendingConnect();
  const attach = attachChatSession('chat', 'claude');
  disposeChatSessions();
  release[0]!();
  await attach;
  expect(client.resume).not.toHaveBeenCalled();
});
