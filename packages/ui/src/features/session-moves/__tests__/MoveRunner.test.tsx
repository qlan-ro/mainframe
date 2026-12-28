/** What a person hears of a move that ends while they are somewhere else. The other workers are fake at `fetch`. */
import { act, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { fixedWorker } from '../fixed-worker';
import { planMove } from '../move-flow';
import { startMove } from '../move-runner';
import { useMoves, useWatchedChat } from '../moves';
import { LINK_ID, MAC, STUDIO, twoWorkers } from './two-workers';

const fake = vi.hoisted(() => ({ opened: vi.fn(), switchTo: vi.fn(), success: vi.fn(), error: vi.fn() }));
vi.mock('@/lib/session-nav', () => ({ openSessionOn: fake.opened }));
vi.mock('@/lib/toast', () => ({ mfToast: { success: fake.success, error: fake.error } }));
vi.mock('../../daemon/active-daemon-context', () => ({ useActiveDaemon: () => ({ switchTo: fake.switchTo }) }));
vi.mock('../../daemon/use-daemon-registry', () => ({
  reloadRemoteDaemons: async () => undefined,
  peekRemoteDaemons: () => [{ id: 'studio', label: 'Studio' }],
  daemonTarget: async (id: string) => ({ id, kind: 'remote', label: 'Studio', baseUrl: STUDIO, token: 't' }),
}));
const { MoveRunner } = await import('../MoveRunner');

function Original() {
  useWatchedChat('c1');
  return null;
}

beforeEach(() => {
  localStorage.clear();
  useMoves.setState({ byChat: {} });
  setActiveDaemon({ id: 'local', kind: 'local', label: 'This Mac', baseUrl: MAC, token: null });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function move(watched: boolean) {
  const workers = twoWorkers();
  vi.stubGlobal('fetch', workers.fetch);
  render(
    <>
      <MoveRunner />
      {watched && <Original />}
    </>,
  );
  const studio = { id: 'studio', label: 'Studio' };
  const to = { sourceId: 'local', chatId: 'c1', workerId: LINK_ID, projectId: 'p9', adapterId: 'claude' };
  const plan = await planMove(to, fixedWorker({ id: 'local', label: 'This Mac' }).moves, fixedWorker(studio).moves);
  act(() => startMove({ plan, to: studio, localId: 'p1' }));
  await waitFor(() => expect(workers.mac.listed).toBe('dest-chat'));
}

it('says that a chat arrived and opens it on request, without switching by itself', async () => {
  await move(false);
  await waitFor(() => expect(fake.success).toHaveBeenCalledTimes(1));
  const [title, { action }] = fake.success.mock.calls[0] as [
    string,
    { action: { label: string; onClick: () => void } },
  ];
  expect(title).toBe('“Fix the checkout total” moved to Studio');
  expect(fake.switchTo).not.toHaveBeenCalled();
  fake.switchTo.mockImplementation(async (target) => setActiveDaemon(target));
  vi.stubGlobal('fetch', async () => Response.json({ success: true, data: [] }));
  action.onClick();
  await waitFor(() => expect(fake.opened).toHaveBeenCalledWith('studio', 'dest-chat'));
});

it('leaves it to the note under the original while that is on screen', async () => {
  await move(true);
  await waitFor(() => expect(useMoves.getState().byChat).toEqual({}));
  expect(fake.success).not.toHaveBeenCalled();
});
