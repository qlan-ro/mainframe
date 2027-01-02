import { TooltipProvider } from '@/components/ui/tooltip';
import { cleanup, render as mount, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CloudApi, CloudProject, CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { mfToast } from '@/lib/toast';
import type { Account } from '../../cloud/account';
import { installGateLayout } from '../../chat/gates/__tests__/gate-layout';
import { DaemonPortProvider } from '../../sessions/runtime/daemon-port-context';
import { SharedBotView } from '../SharedBotView';

vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn() } }));
vi.mock('../../sessions/use-projects', () => ({ useProjects: () => ({ projects: [] }) }));
vi.mock('../../sessions/runtime/use-worker-index', async (original) => ({
  ...(await original<object>()),
  useOwnListReady: () => true,
}));
vi.mock('../../sessions/sidebar/use-shown-projects', () => ({ useShownProjects: () => [] }));

const onAsk = vi.fn();

function show(context = scope(), sessionId?: string, shown = bot) {
  return mount(
    <DaemonPortProvider port={1}>
      <TooltipProvider>
        <SharedBotView scope={context} localId="p1" bot={shown} sessionId={sessionId} onAsk={onAsk} />
      </TooltipProvider>
    </DaemonPortProvider>,
  );
}

const project: CloudProject = {
  id: 'northwind',
  name: 'Northwind',
  membershipId: 'james',
  role: 'member',
  coordinatorName: null,
  coordinatorRevision: 0,
};
const bot: SharedBot = {
  id: 'designer',
  projectId: 'northwind',
  workerId: 'studio',
  workerName: 'Studio Server',
  audienceRevision: 1,
  name: 'Shared Designer',
  adapterId: null,
  model: null,
  createdBy: 'owner',
  createdAt: '2026-12-19T09:00:00Z',
  revision: 1,
  removedAt: null,
  audience: 'project',
};
const GATEWAY = 'https://bot-64657369676e6572.workers.example.test/shared-bot';
const data = (body: unknown) => ({ status: 200, body: { data: body } });
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

function session(membershipId: string, rows: { role: string; text: string; stopped?: boolean }[], extra: object = {}) {
  const shaped = rows.map((r) => ({ ...r, complete: true }));
  return {
    id: `s-${membershipId}`,
    membershipId,
    kind: 'direct',
    updatedAt: '2026-12-19T10:00:00Z',
    running: false,
    revision: 'r1',
    rows: shaped,
    ...extra,
  };
}

const studio = { id: 'studio', name: 'Studio Server', projectId: 'northwind', workspaceId: 'w', retiredAt: null };

function scope() {
  const transport = vi.fn<CloudTransport>(async ({ path }) => {
    if (path.endsWith('/access')) return data({ botId: bot.id, ticket: 'ticket-1', expiresAt: '2999-01-01T00:00:00Z' });
    if (path.endsWith('/release')) return data(null);
    return data([{ ...studio, projectWide: true, publicId: 'p', revision: 1 }]);
  });
  const members = vi.fn(async () => [
    { id: 'u1', name: 'James', membershipId: 'james', role: 'member' as const },
    { id: 'u2', name: 'Olivia', membershipId: 'olivia', role: 'owner' as const },
  ]);
  const account = {
    profile: { id: 'u1', name: 'James' },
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
  onAsk.mockReset();
  vi.mocked(mfToast.error).mockReset();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('lets a member read a teammate’s chat along, and ask the bot in their own', async () => {
  fetcher.mockResolvedValue(
    reply(200, {
      data: session('olivia', [
        { role: 'user', text: 'A landing page' },
        { role: 'assistant', text: 'Draft **ready**' },
      ]),
    }),
  );
  show(scope(), 's-olivia');
  expect(await screen.findByText('Olivia’s chat with Shared Designer. You can read along.')).toBeVisible();
  expect(await screen.findByText('ready')).toBeVisible();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(fetcher.mock.calls[0]![0]).toBe(`${GATEWAY}/sessions/s-olivia`);
  await userEvent.click(screen.getByRole('button', { name: 'Ask Shared Designer' }));
  expect(onAsk).toHaveBeenCalledOnce();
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
  const view = show();
  await user.type(await screen.findByRole('textbox', { name: 'Message Shared Designer' }), 'Hero copy?');
  expect(screen.getByTestId('shared-bot-audience')).toHaveTextContent(
    'Olivia can read this chat, and so can people added later.',
  );
  await user.click(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByTestId('shared-bot-send-error')).toBeVisible();

  view.unmount();
  online = true;
  show();
  const input = await screen.findByRole('textbox', { name: 'Message Shared Designer' });
  expect(input).toHaveValue('Hero copy?');
  await user.click(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() => expect(input).toHaveValue(''));
  expect(await screen.findByTestId('chat-user-message')).toHaveTextContent('Hero copy?');
  const ids = new Set(posts.map((p) => (p as { requestId: string }).requestId));
  expect(posts).toHaveLength(3);
  expect(ids.size).toBe(1);
  expect(posts[0]).toMatchObject({ kind: 'direct', audienceRevision: 1, question: 'Hero copy?' });
});

it('keeps a conversation readable after the owner removed the bot, and takes no more messages', async () => {
  fetcher.mockResolvedValue(reply(200, { data: session('james', [{ role: 'user', text: 'Hero copy?' }]) }));
  show(scope(), 's-james', { ...bot, removedAt: '2026-12-22T09:00:00Z' });
  expect(await screen.findByText(/owner removed Shared Designer. You can still read/)).toBeVisible();
  expect(screen.getByTestId('chat-user-message')).toHaveTextContent('Hero copy?');
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Ask Shared Designer' })).toBeNull();
});

it('removes the conversation when the worker refuses a fresh ticket', async () => {
  fetcher.mockImplementation(async () => reply(403, { code: 'forbidden', error: 'No access' }));
  show(scope(), 's-olivia');
  expect(await screen.findByTestId('shared-bot-lost')).toHaveTextContent('You no longer have access');
  expect(screen.queryByTestId('chat-transcript')).toBeNull();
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

it.each([
  ['on the steps of its run', [{ role: 'tool', text: 'Bash' }], 'Stopped'],
  ['by itself when the run had no steps', [{ role: 'assistant', text: 'Half an ans' }], 'Stopped'],
])('marks a stop %s, for a teammate too', async (_, rows, mark) => {
  const asked = { role: 'user', text: 'A landing page', stopped: true };
  fetcher.mockResolvedValue(reply(200, { data: session('olivia', [asked, ...rows]) }));
  show(scope(), 's-olivia');
  expect(await screen.findByText(mark)).toBeVisible();
  expect(screen.getAllByText(/^Stopped/)).toHaveLength(1);
});

/** A new request takes no press for its first half second. */
const armed = () => waitFor(() => expect(screen.getByTestId('chat-gate-guard')).toHaveAttribute('data-armed'));

it('asks the initiator on the app’s own permission card, and lets them stop their consult', async () => {
  installGateLayout();
  const posts = controlled({
    permission: () => reply(200, { data: { answered: true } }),
    stop: () => reply(200, { data: { stopped: true } }),
  });
  const user = userEvent.setup();
  show(scope(), 's-james');
  expect(await screen.findByTestId('chat-permission-command')).toHaveTextContent('pnpm run build');
  expect(within(screen.getByTestId('chat-permission-options')).getAllByRole('button')).toEqual([
    screen.getByRole('button', { name: 'Allow once' }),
    screen.getByRole('button', { name: 'Deny' }),
  ]);
  expect(screen.queryByRole('textbox')).toBeNull();
  await armed();
  await user.click(screen.getByRole('button', { name: 'Allow once' }));
  await user.click(screen.getByRole('button', { name: 'Stop the turn' }));
  await waitFor(() => expect(posts).toHaveLength(2));
  expect(posts).toEqual([
    { url: `${GATEWAY}/sessions/s-james/permission`, body: { permissionId: 'ask-1', decision: 'allow' } },
    { url: `${GATEWAY}/sessions/s-james/stop`, body: undefined },
  ]);
  expect(mfToast.error).not.toHaveBeenCalled();
});

it.each([
  ['an expired request', 'Deny', 'permission', 409, 'This request is no longer waiting for an answer.'],
  ['a stop the worker refuses', 'Stop the turn', 'stop', 503, 'The worker is busy.'],
])('shows the worker’s answer to %s', async (_name, button, route, status, message) => {
  installGateLayout();
  controlled({ [route]: () => reply(status, { code: 'refused', error: message }) });
  const user = userEvent.setup();
  show(scope(), 's-james');
  const press = await screen.findByRole('button', { name: button });
  await armed();
  await user.click(press);
  await waitFor(() => expect(mfToast.error).toHaveBeenCalledWith(expect.any(String), { description: message }));
});

it('asks again for a request it couldn’t load', async () => {
  controlled({});
  const answer = fetcher.getMockImplementation()!;
  let online = false;
  fetcher.mockImplementation(async (url, init) => {
    if (!online && String(url).endsWith('/permission/ask-1')) return reply(503, { code: 'busy', error: 'Busy' });
    return answer(url, init);
  });
  show(scope(), 's-james');
  const retry = await screen.findByRole('button', { name: 'Retry' });
  expect(screen.queryByRole('button', { name: 'Allow once' })).toBeNull();
  online = true;
  await userEvent.click(retry);
  expect(await screen.findByTestId('chat-permission-command')).toHaveTextContent('pnpm run build');
});

it('has Stop in the place of Send while the bot answers the reader', async () => {
  fetcher.mockImplementation(async () =>
    reply(200, { data: session('james', [{ role: 'user', text: 'Hero copy?' }], { running: true }) }),
  );
  show(scope(), 's-james');
  expect(await screen.findByRole('button', { name: 'Stop the turn' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
});

it('gives a teammate no way to approve or stop a run that waits on its initiator', async () => {
  fetcher.mockResolvedValue(reply(200, { data: session('olivia', [{ role: 'user', text: 'Ship it' }], WAITING) }));
  show(scope(), 's-olivia');
  expect(await screen.findByTestId('shared-bot-waiting')).toHaveTextContent('Waiting for Olivia');
  for (const name of ['Allow once', 'Deny', 'Stop the turn']) expect(screen.queryByRole('button', { name })).toBeNull();
  expect(screen.queryByText(/Bash/)).toBeNull();
  expect(fetcher.mock.calls.every(([, init]) => init?.method !== 'POST')).toBe(true);
});

it('lets the project owner stop a teammate’s run, and answer nothing in it', async () => {
  const waiting = session('olivia', [{ role: 'user', text: 'Ship it' }], { ...WAITING, canStop: true });
  const posts: string[] = [];
  fetcher.mockImplementation(async (url, init) => {
    if (init?.method !== 'POST') return reply(200, { data: waiting });
    posts.push(String(url));
    return reply(200, { data: { stopped: true } });
  });
  show(scope(), 's-olivia');
  expect(await screen.findByTestId('shared-bot-waiting')).toHaveTextContent('Waiting for Olivia');
  for (const name of ['Allow once', 'Deny']) expect(screen.queryByRole('button', { name })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Stop the turn' }));
  await waitFor(() => expect(posts).toEqual([`${GATEWAY}/sessions/s-olivia/stop`]));
});

it('stops asking for tickets if the view closes during a session read', async () => {
  let finish!: (response: Response) => void;
  const context = scope();
  fetcher.mockReturnValue(
    new Promise<Response>((resolve) => {
      finish = resolve;
    }),
  );
  const view = show(context, 's-olivia');
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  vi.useFakeTimers();
  try {
    view.unmount();
    finish(reply(200, { data: session('olivia', []) }));
    await vi.advanceTimersByTimeAsync(15_000);
    const calls = vi.mocked(context.account.transport).mock.calls;
    expect(calls.filter(([r]) => r.path.endsWith('/access'))).toHaveLength(1);
    expect(calls.filter(([r]) => r.path.endsWith('/release'))).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});

it('says what is missing when the bot’s service never answers', async () => {
  fetcher.mockRejectedValue(new TypeError('Failed to fetch'));
  show();
  expect(await screen.findByTestId('shared-bot-offline')).toHaveTextContent(
    'If this bot has never answered, whoever runs Studio Server has to start the bot’s service there.',
  );
});
