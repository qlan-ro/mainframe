import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useWorkerSessions } from '../../../sessions/runtime/worker-sessions';
import { putDecision } from '../pending-handoffs';
import { usePendingProposals } from '../use-pending-proposals';

const fake = vi.hoisted(() => ({ handoffs: vi.fn() }));
vi.mock('../../placement/worker-client', async (original) => ({
  ...(await original<typeof import('../../placement/worker-client')>()),
  workerApi: async (workerId: string) => ({
    handoffs: (projectId: string, chatId: string) => fake.handoffs(workerId, projectId, chatId),
  }),
}));

let serial = 0;
let chat = '';
const row = { id: 'h', name: 'Finch', question: 'Check the dates', status: 'pending', chatId: null };
const worker = (custom: object = {}, over: object = {}) => ({
  items: [
    { id: chat, title: 'Plan', custom: { projectId: 'p', updatedAt: 1, ...custom } },
    { id: `${chat}-bot`, title: 'Copy', custom: { projectId: 'p', updatedAt: 1 } },
  ],
  bots: {
    lead: { id: 'lead', name: 'Coordinator', coordinator: true, chatId: chat },
    finch: { id: 'finch', name: 'Finch', coordinator: false, chatId: `${chat}-bot` },
  },
  projects: [{ id: 'p', name: 'Garden' }],
  online: true,
  ...over,
});
const show = (workers: object) => act(() => useWorkerSessions.setState({ workers: workers as never }));

beforeEach(() => {
  chat = `home-${serial++}`;
  fake.handoffs.mockReset().mockResolvedValue([row]);
});

it('lists what coordinators proposed on every worker that answers, until it is decided', async () => {
  show({ studio: worker(), den: worker({}, { online: false }) });
  const { result } = renderHook(() => usePendingProposals());
  await waitFor(() => expect(result.current).toHaveLength(1));
  const home = { workerId: 'studio', projectId: 'p', chatId: chat };
  expect(result.current[0]).toMatchObject({
    home,
    coordinator: 'Coordinator',
    project: 'Garden',
    elsewhere: true,
    row,
  });
  expect(fake.handoffs.mock.calls).toEqual([['studio', 'p', chat]]);
  act(() => putDecision(home, { ...row, status: 'declined' } as never));
  expect(result.current).toEqual([]);
});

it('reads a conversation again when its coordinator finished, not while it works', async () => {
  fake.handoffs.mockResolvedValueOnce([]);
  show({ studio: worker() });
  const { result } = renderHook(() => usePendingProposals());
  await waitFor(() => expect(fake.handoffs).toHaveBeenCalledOnce());
  show({ studio: worker({ isRunning: true, updatedAt: 2 }) });
  expect(fake.handoffs).toHaveBeenCalledOnce();
  show({ studio: worker({ updatedAt: 3 }) });
  await waitFor(() => expect(result.current).toHaveLength(1));
});

it('asks again after a failed read once the window gets focus', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  fake.handoffs.mockRejectedValueOnce(new Error('offline'));
  show({ studio: worker() });
  const { result } = renderHook(() => usePendingProposals());
  await waitFor(() => expect(fake.handoffs).toHaveBeenCalledOnce());
  act(() => void window.dispatchEvent(new Event('focus')));
  await waitFor(() => expect(result.current).toHaveLength(1));
});
