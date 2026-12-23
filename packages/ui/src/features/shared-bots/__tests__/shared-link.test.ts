import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { Account } from '../../cloud/account';
import { shareLink } from '../shared-link';

const seat = { id: 'northwind', membershipId: 'james' };
let transport: ReturnType<typeof vi.fn<CloudTransport>>;
const account = () => ({ transport }) as unknown as Account;
const sent = (suffix: string) => transport.mock.calls.filter(([{ path }]) => path.endsWith(suffix)).length;

beforeEach(() => {
  let issued = 0;
  transport = vi.fn<CloudTransport>(async ({ path }) => {
    const botId = path.split('/').slice(-2)[0];
    const access = { botId, ticket: `t${++issued}`, expiresAt: '2999-01-01T00:00:00Z' };
    return { status: 200, body: { data: path.endsWith('/access') ? access : null } };
  });
  vi.stubEnv('VITE_MAINFRAME_WORKER_DOMAIN', 'workers.example.test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ data: [] }), { status: 200 })),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('gives everything that shows one bot a single ticket, released by the last to leave', async () => {
  const sidebar = shareLink(account(), seat, 'designer');
  const conversation = shareLink(account(), seat, 'designer');
  const other = shareLink(account(), seat, 'writer');
  await Promise.all([sidebar.sessions(), conversation.sessions()]);
  expect(sent('/designer/access')).toBe(1);
  await other.sessions();
  expect(sent('/writer/access')).toBe(1);

  sidebar.close();
  sidebar.close();
  await conversation.sessions();
  expect([sent('/designer/access'), sent('/release')]).toEqual([1, 0]);
  conversation.close();
  expect(sent('/release')).toBe(1);
  await expect(conversation.sessions()).rejects.toThrow('Closed');

  await shareLink(account(), seat, 'designer').sessions();
  expect(sent('/designer/access')).toBe(2);
});
