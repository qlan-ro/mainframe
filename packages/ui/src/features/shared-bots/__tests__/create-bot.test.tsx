import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { CloudApi, CloudProject, CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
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
    profile: { id: 'u', email: 'e', name: 'n' },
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
  act(() => hook.result.current.setConfirmed(true));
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

it('withdraws the confirmation and reloads when the template changed after review', async () => {
  const ctx = setup(async () => ({ status: 409, body: { code: 'stale_revision', error: 'This template changed.' } }));
  await review(ctx.hook);
  ctx.bump();
  await act(() => ctx.hook.result.current.create());
  expect(ctx.hook.result.current.confirmed).toBe(false);
  expect(ctx.hook.result.current.ready).toBe(false);
  await waitFor(() => expect(ctx.hook.result.current.template?.revision).toBe(3));
});
