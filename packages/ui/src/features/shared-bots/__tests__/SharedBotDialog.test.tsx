import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CloudApi, CloudProject, CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import type { Account } from '../../cloud/account';
import { SharedBotDialog } from '../SharedBotDialog';

const project: CloudProject = { id: 'northwind', name: 'Northwind', membershipId: 'james', role: 'member' };
const bot: SharedBot = {
  id: 'designer',
  projectId: 'northwind',
  workerId: 'studio',
  templateId: 'tpl',
  templateRevision: 2,
  name: 'Shared Designer',
  adapterId: null,
  model: null,
  createdBy: 'owner',
  createdAt: '2026-12-19T09:00:00Z',
};
const GATEWAY = 'https://bot-64657369676e6572.workers.example.test/shared-bot';
const data = (body: unknown) => ({ status: 200, body: { data: body } });
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

function session(membershipId: string, rows: { role: string; text: string }[]) {
  const shaped = rows.map((r) => ({ ...r, complete: true }));
  return {
    id: `s-${membershipId}`,
    membershipId,
    kind: 'direct',
    updatedAt: '2026-12-19T10:00:00Z',
    running: false,
    rows: shaped,
  };
}

function scope() {
  const transport = vi.fn<CloudTransport>(async ({ path }) => {
    if (path.endsWith('/access')) return data({ botId: bot.id, ticket: 'ticket-1', expiresAt: '2999-01-01T00:00:00Z' });
    if (path.endsWith('/release')) return data(null);
    return data([
      {
        id: 'studio',
        name: 'Studio Server',
        projectId: 'northwind',
        retiredAt: null,
        workspaceId: 'w',
        revision: 1,
        publicId: 'p',
      },
    ]);
  });
  const members = vi.fn(async () => [
    { id: 'u2', email: 'olivia@example.test', name: 'Olivia', membershipId: 'olivia', role: 'member' as const },
  ]);
  const account = {
    profile: { id: 'u1', email: 'james@example.test', name: 'James' },
    api: { members } as unknown as CloudApi,
    signal: new AbortController().signal,
    transport,
  } satisfies Account;
  return { account, project };
}

const fetcher = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.stubEnv('VITE_MAINFRAME_WORKER_DOMAIN', 'workers.example.test');
  vi.stubGlobal('fetch', fetcher);
});
afterEach(() => {
  cleanup();
  fetcher.mockReset();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('shows a teammate’s conversation read-only with attribution', async () => {
  fetcher.mockResolvedValue(
    reply(200, {
      data: session('olivia', [
        { role: 'user', text: 'A landing page' },
        { role: 'assistant', text: 'Draft ready' },
      ]),
    }),
  );
  render(<SharedBotDialog scope={scope()} bot={bot} sessionId="s-olivia" onClose={() => undefined} />);
  expect(await screen.findByText('Draft ready')).toBeVisible();
  expect(screen.getByTestId('shared-bot-readonly')).toHaveTextContent('Started by Olivia');
  expect(screen.getByText('Olivia')).toBeVisible();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(fetcher.mock.calls[0]![0]).toBe(`${GATEWAY}/sessions/s-olivia`);
});

it('keeps an unsent message across a failure and reopening, then replays it with one request ID', async () => {
  const posts: unknown[] = [];
  let online = false;
  fetcher.mockImplementation(async (url, init) => {
    if (init?.method === 'POST') {
      posts.push(JSON.parse(String(init.body)));
      if (!online) throw new TypeError('Network down');
      return reply(200, { data: { id: 's-james' } });
    }
    if (String(url).endsWith('/sessions')) return reply(200, { data: [] });
    return reply(200, { data: session('james', [{ role: 'user', text: 'Hero copy?' }]) });
  });
  const user = userEvent.setup();
  const view = render(<SharedBotDialog scope={scope()} bot={bot} onClose={() => undefined} />);
  await user.type(await screen.findByRole('textbox', { name: 'Message Shared Designer' }), 'Hero copy?');
  expect(screen.getByTestId('shared-bot-audience')).toHaveTextContent('Everyone with access to Studio Server');
  await user.click(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByTestId('shared-bot-send-error')).toBeVisible();

  view.unmount();
  online = true;
  render(<SharedBotDialog scope={scope()} bot={bot} onClose={() => undefined} />);
  const input = await screen.findByRole('textbox', { name: 'Message Shared Designer' });
  expect(input).toHaveValue('Hero copy?');
  await user.click(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() => expect(input).toHaveValue(''));
  expect(await screen.findByTestId('shared-bot-row-0')).toHaveTextContent('You');
  const ids = new Set(posts.map((p) => (p as { requestId: string }).requestId));
  expect(posts).toHaveLength(3);
  expect(ids.size).toBe(1);
  expect(posts[0]).toMatchObject({ kind: 'direct', question: 'Hero copy?' });
});

it('removes the conversation when the worker refuses a fresh ticket', async () => {
  fetcher.mockImplementation(async () => reply(403, { code: 'forbidden', error: 'No access' }));
  render(<SharedBotDialog scope={scope()} bot={bot} sessionId="s-olivia" onClose={() => undefined} />);
  expect(await screen.findByTestId('shared-bot-lost')).toHaveTextContent('You no longer have access');
  expect(screen.queryByTestId('shared-bot-transcript')).toBeNull();
});
