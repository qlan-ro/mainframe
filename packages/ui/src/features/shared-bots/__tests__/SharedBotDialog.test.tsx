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

function session(membershipId: string, rows: { role: string; text: string }[], extra: object = {}) {
  const shaped = rows.map((r) => ({ ...r, complete: true }));
  return {
    id: `s-${membershipId}`,
    membershipId,
    kind: 'direct',
    updatedAt: '2026-12-19T10:00:00Z',
    running: false,
    rows: shaped,
    ...extra,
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

const WAITING = { kind: 'consult', running: true, waiting: true, permission: { id: 'ask-1', toolName: 'Bash' } };

function controlled(answers: Record<string, () => Response>) {
  const posts: { url: string; body: unknown }[] = [];
  fetcher.mockImplementation(async (url, init) => {
    if (String(url).endsWith('/permission/ask-1')) return reply(200, { data: { command: 'pnpm run build' } });
    if (init?.method !== 'POST')
      return reply(200, { data: session('james', [{ role: 'user', text: 'Tidy' }], WAITING) });
    posts.push({ url: String(url), body: init.body ? JSON.parse(String(init.body)) : undefined });
    return answers[String(url).split('/').pop()!]!();
  });
  return posts;
}

it('lets the initiator answer a tool request once and stop their consult', async () => {
  const posts = controlled({
    permission: () => reply(200, { data: { answered: true } }),
    stop: () => reply(200, { data: { stopped: true } }),
  });
  const user = userEvent.setup();
  render(<SharedBotDialog scope={scope()} bot={bot} sessionId="s-james" onClose={() => undefined} />);
  expect(await screen.findByTestId('shared-bot-permission')).toHaveTextContent('Allow Bash to run once?');
  expect(screen.queryByTestId('shared-bot-readonly')).toBeNull();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(await screen.findByText(/pnpm run build/)).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Allow once' }));
  await user.click(screen.getByRole('button', { name: 'Stop' }));
  await waitFor(() => expect(posts).toHaveLength(2));
  expect(posts).toEqual([
    { url: `${GATEWAY}/sessions/s-james/permission`, body: { permissionId: 'ask-1', decision: 'allow' } },
    { url: `${GATEWAY}/sessions/s-james/stop`, body: undefined },
  ]);
  expect(screen.queryByTestId('shared-bot-control-error')).toBeNull();
});

it.each([
  ['an expired request', 'Deny', 'permission', 409, 'This request is no longer waiting for an answer.'],
  ['a stop the worker refuses', 'Stop', 'stop', 503, 'Couldn’t stop the run. Try again.'],
])('shows the worker’s answer to %s', async (_name, button, route, status, message) => {
  controlled({ [route]: () => reply(status, { code: 'refused', error: message }) });
  const user = userEvent.setup();
  render(<SharedBotDialog scope={scope()} bot={bot} sessionId="s-james" onClose={() => undefined} />);
  await user.click(await screen.findByRole('button', { name: button }));
  expect(await screen.findByTestId('shared-bot-control-error')).toHaveTextContent(message);
});

it('gives a teammate no way to approve or stop a run that waits on its initiator', async () => {
  fetcher.mockResolvedValue(reply(200, { data: session('olivia', [{ role: 'user', text: 'Ship it' }], WAITING) }));
  render(<SharedBotDialog scope={scope()} bot={bot} sessionId="s-olivia" onClose={() => undefined} />);
  expect(await screen.findByTestId('shared-bot-waiting')).toHaveTextContent('Waiting for Olivia');
  for (const name of ['Allow once', 'Deny', 'Stop']) expect(screen.queryByRole('button', { name })).toBeNull();
  expect(screen.queryByText(/Bash/)).toBeNull();
  expect(fetcher.mock.calls.every(([, init]) => init?.method !== 'POST')).toBe(true);
});
