import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import type { CloudApi, CloudProject, CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { CreateSharedBotDialog } from '../CreateSharedBotDialog';
import { useCreateBot } from '../use-create-bot';

const project: CloudProject = {
  id: 'northwind',
  name: 'Northwind',
  membershipId: 'owner',
  role: 'owner',
  coordinatorName: null,
  coordinatorRevision: 0,
};
const template = (revision: number) => ({
  id: 'tpl',
  projectId: 'northwind',
  name: 'Designer',
  revision,
  instructions: 'Follow the brand guide.',
  skills: [],
  adapterId: null,
  model: null,
  delegation: 'ask',
});
const worker = (id: string, workspaceId: string | null) => ({
  id,
  projectId: 'northwind',
  name: id,
  projectWide: false,
  publicId: id,
  retiredAt: null,
  workspaceId,
  revision: 1,
});

afterEach(() => {
  cleanup();
  resetHostForTesting();
});

const data = (body: unknown) => ({ status: 200, body: { data: body } });

function setup(create: (body: Record<string, unknown>, attempt: number) => Promise<{ status: number; body: unknown }>) {
  let revision = 2;
  let attempts = 0;
  const transport = vi.fn<CloudTransport>(async ({ path, method, body }) => {
    if (method === 'POST') return create(body as Record<string, unknown>, ++attempts);
    if (path.endsWith('/bot-templates')) return data([template(revision)]);
    return data([worker('studio', 'ws'), worker('elsewhere', null)]);
  });
  const account = {
    profile: { id: 'u', name: 'n' },
    api: {} as CloudApi,
    signal: new AbortController().signal,
    transport,
  };
  const created = vi.fn();
  const hook = renderHook(() => useCreateBot({ account, project }, created));
  return { hook, transport, created, bump: () => (revision = 3) };
}

async function review(hook: ReturnType<typeof setup>['hook']) {
  await waitFor(() => expect(hook.result.current.options.status).toBe('ready'));
  act(() => hook.result.current.choose({ templateId: 'tpl' }));
  act(() => hook.result.current.choose({ workerId: 'studio' }));
}

it('offers only workers the owner holds a live grant on, and creates from the reviewed revision', async () => {
  const bodies: Record<string, unknown>[] = [];
  const { hook, created } = setup(async (body, attempt) => {
    bodies.push(body);
    if (attempt === 1) throw new TypeError('Network down');
    return data({ id: 'bot', name: 'Designer' });
  });
  await review(hook);
  expect(hook.result.current.options.workers.map((w) => w.id)).toEqual(['studio']);
  await act(() => hook.result.current.create());
  expect(hook.result.current.error).toBe('Network down');
  await act(() => hook.result.current.create());
  expect(created).toHaveBeenCalledWith({ id: 'bot', name: 'Designer' });
  expect(bodies[0]).toMatchObject({ workerId: 'studio', templateId: 'tpl', templateRevision: 2, name: 'Designer' });
  expect(bodies[1]!.requestId).toBe(bodies[0]!.requestId);
});

it('creates nothing and shows the new template when it changed after review', async () => {
  const ctx = setup(async () => ({ status: 409, body: { code: 'stale_revision', error: 'This template changed.' } }));
  await review(ctx.hook);
  ctx.bump();
  await act(() => ctx.hook.result.current.create());
  expect(ctx.created).not.toHaveBeenCalled();
  expect(ctx.hook.result.current.error).toBe('This template changed.');
  await waitFor(() => expect(ctx.hook.result.current.template?.revision).toBe(3));
});

it.each([
  ['beside one that can', ['studio', 'box'], false],
  ['when it is the only one', ['box'], true],
])('leaves out a worker this Mac installed over SSH, %s, and says why', async (_, ids, none) => {
  const list = async () => [{ workerId: 'native', cloudWorkerId: 'box' }];
  setHostForTesting(Object.assign(new FakeHostBridge(), { personalWorkers: { list } }) as never);
  const transport = vi.fn<CloudTransport>(async ({ path }) =>
    data(path.endsWith('/bot-templates') ? [template(1)] : ids.map((id) => worker(id, 'ws'))),
  );
  const members = async () => [];
  const signal = new AbortController().signal;
  const account = { profile: { id: 'u', name: 'n' }, api: { members } as unknown as CloudApi, signal, transport };
  const prepare = { privateBot: vi.fn(), worker: vi.fn() };
  render(
    <CreateSharedBotDialog scope={{ account, project }} prepare={prepare} onClose={vi.fn()} onCreated={vi.fn()} />,
  );
  expect(await screen.findByText(/box can’t run shared bots yet, because Mainframe set it up over SSH/)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Open Workers' }) !== null).toBe(none);
  if (none) return;
  await userEvent.click(screen.getByRole('combobox', { name: 'Project worker' }));
  expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['studio']);
});
