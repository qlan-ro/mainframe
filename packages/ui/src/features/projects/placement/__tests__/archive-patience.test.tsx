import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { workerApi } from '../worker-client';

const ANSWER_MS = 30_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(globalThis, 'fetch').mockImplementation(
    (_url, init) =>
      new Promise((resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        setTimeout(() => resolve(Response.json({ success: true, data: {} })), ANSWER_MS);
      }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('waits for a worker that archives, and gives up on one that only has to list', async () => {
  const api = await workerApi(getActiveDaemon().id);
  const settled = Promise.allSettled([api.archiveCheck('chat'), api.sessions.archive('chat', true), api.projects()]);
  await vi.advanceTimersByTimeAsync(ANSWER_MS);
  expect((await settled).map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled', 'rejected']);
});
