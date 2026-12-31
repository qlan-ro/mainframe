import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DaemonTarget } from '@qlan-ro/mainframe-types';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { openSessionOn } from '@/lib/session-nav';
import { daemonTarget, useRemoteDaemons } from '@/features/daemon/use-daemon-registry';
import { confirmWorkerBinding } from '@/features/sessions/run-on/worker-bindings';
import { answerWorkerProject, useProjectQuestion } from '../choose-project';
import { createOnWorker, openHome, openRemoteBot, type HomeArgs } from '../open-placed';
import {
  addRemoteBot,
  coordinatorSlot,
  readPlacement,
  recordOpened,
  setDefaultWorker,
  usePlacement,
} from '../placement-store';
import { readProjectless, useProjectless } from '../projectless-bots';
import { WorkerUnavailable, workerApi } from '../worker-client';

vi.mock('@/lib/host', () => ({
  getHost: () => ({
    daemons: {
      list: async () => [{ id: 'studio', kind: 'remote', label: 'Studio', host: 'studio.example' }],
      getToken: async () => 'studio-token',
    },
  }),
}));
vi.mock('@/lib/session-nav', () => ({ openSessionOn: vi.fn(async () => true) }));

const LOCAL: DaemonTarget = {
  id: 'local',
  kind: 'local',
  label: 'This Mac',
  baseUrl: 'http://127.0.0.1:1',
  token: null,
};
const STUDIO = 'https://studio.example';
const coordinator = { id: 'coordinator', name: 'Coordinator', coordinator: true, adapterId: 'claude', chatId: null };
const worker = {
  online: true,
  started: false,
  projects: [{ id: 'sp', name: 'Northwind', path: '/srv/northwind', available: true }],
  calls: [] as string[],
};

function reply(data: unknown, status = 200) {
  return new Response(JSON.stringify(status === 200 ? { success: true, data } : { error: 'Not found' }), { status });
}

function route(method: string, path: string, body?: string): Response {
  if (path === '/api/projects/mainframe-no-project/bots')
    return reply({
      bots: [
        {
          ...coordinator,
          coordinator: false,
          name: 'Finch',
          id: 'other-finch',
          instructions: 'private',
        },
        { ...coordinator, id: 'assistant', name: 'Personal assistant' },
      ],
    });
  if (path === '/api/projects') return reply(worker.projects);
  if (path === '/api/projects/sp/bots' && method === 'GET') return reply({ bots: [coordinator] });
  if (path === '/api/projects/sp/bots' && method === 'POST')
    return reply({ ...coordinator, id: 'finch', coordinator: false, name: JSON.parse(body ?? '{}').name });
  if (path === '/api/projects/sp/bots/coordinator/conversation') return reply({ id: 'c-studio' });
  if (path === '/api/projects/mainframe-no-project/bots/other-finch/conversation') return reply({ id: 'c-finch' });
  if (path === '/api/chats/c-finch')
    return reply({ id: 'c-finch', projectId: 'mainframe-no-project', noProject: true });
  if (path === '/api/chats/c-studio')
    return reply({
      id: 'c-studio',
      projectId: 'sp',
      noProject: false,
      totalTokensInput: 0,
      claudeSessionId: worker.started ? 's' : undefined,
    });
  return reply(null, 404);
}

beforeEach(async () => {
  localStorage.clear();
  usePlacement.setState(readPlacement());
  Object.assign(worker, { online: true, started: false, calls: [] });
  setActiveDaemon(LOCAL);
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const { origin, pathname } = new URL(url);
    if (origin !== STUDIO || !worker.online) throw new TypeError('Failed to fetch');
    const auth = (init.headers as Record<string, string> | undefined)?.Authorization;
    worker.calls.push(`${init.method ?? 'GET'} ${pathname} ${auth}`);
    return route(init.method ?? 'GET', pathname, init.body as string | undefined);
  });
  renderHook(() => useRemoteDaemons());
  await waitFor(async () => expect(await daemonTarget('studio')).toBeDefined());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(openSessionOn).mockReset();
});

function home(): HomeArgs & { openHere: ReturnType<typeof vi.fn> } {
  return {
    projectId: 'p',
    originName: 'Northwind',
    openHere: vi.fn(async () => undefined),
    switchToWorker: async (id) => setActiveDaemon((await daemonTarget(id))!),
  };
}

const slot = coordinatorSlot({ workerId: 'local', projectId: 'p' });

it('starts an empty coordinator on the default worker, in the project the person confirms there', async () => {
  setDefaultWorker('studio');
  const args = home();
  const opening = openHome(args);
  await waitFor(() => expect(useProjectQuestion.getState().pending?.originName).toBe('Northwind'));
  answerWorkerProject('sp');
  await opening;

  expect(args.openHere).not.toHaveBeenCalled();
  expect(getActiveDaemon().id).toBe('studio');
  expect(worker.calls).toContain('POST /api/projects/sp/bots/coordinator/conversation Bearer studio-token');
  expect(openSessionOn).toHaveBeenCalledExactlyOnceWith('studio', 'c-studio', undefined);
  expect(usePlacement.getState().opened[slot]).toEqual({ workerId: 'studio', projectId: 'sp', chatId: 'c-studio' });
});

it('does not silently restart on this Mac after the original worker was unpaired', async () => {
  recordOpened(slot, { workerId: 'unpaired', projectId: 'sp', chatId: 'c-studio' });
  setDefaultWorker('local');
  const args = home();
  await expect(openHome(args)).rejects.toBeInstanceOf(WorkerUnavailable);
  expect(args.openHere).not.toHaveBeenCalled();
  expect(usePlacement.getState().opened[slot]?.chatId).toBe('c-studio');
});

it('keeps a started conversation on its worker after the default changes, and opens nothing while it is offline', async () => {
  recordOpened(slot, { workerId: 'studio', projectId: 'sp', chatId: 'c-studio' });
  worker.started = true;
  setDefaultWorker('local');
  const args = home();
  await openHome(args);
  expect(args.openHere).not.toHaveBeenCalled();
  expect(openSessionOn).toHaveBeenCalledExactlyOnceWith('studio', 'c-studio', undefined);
  expect(usePlacement.getState().pins[slot]?.workerId).toBe('studio');

  setActiveDaemon(LOCAL);
  worker.online = false;
  const offline = home();
  await expect(openHome(offline)).rejects.toBeInstanceOf(WorkerUnavailable);
  expect(offline.openHere).not.toHaveBeenCalled();
  expect(getActiveDaemon().id).toBe('local');
});

it('asks again when the project chosen before is gone from the worker, and cancelling opens nothing', async () => {
  setDefaultWorker('studio');
  confirmWorkerBinding({ originWorkerId: 'local', originProjectId: 'p', workerId: 'studio' }, 'deleted');
  const args = home();
  const opening = openHome(args);
  await waitFor(() => expect(useProjectQuestion.getState().pending?.missing).toBe(true));
  answerWorkerProject(undefined);
  await opening;
  expect(args.openHere).not.toHaveBeenCalled();
  expect(getActiveDaemon().id).toBe('local');
  expect(worker.calls.some((c) => c.includes('/conversation'))).toBe(false);
});

it('creates a specialist on another worker and keeps only its reference on this device', async () => {
  confirmWorkerBinding({ originWorkerId: 'local', originProjectId: 'p', workerId: 'studio' }, 'sp');
  const origin = { workerId: 'local', projectId: 'p' };
  const input = { name: 'Finch', instructions: 'Private plan for the launch', adapterId: 'claude' };
  await createOnWorker('studio', origin, 'Northwind', input);

  expect(worker.calls).toContain('POST /api/projects/sp/bots Bearer studio-token');
  expect(usePlacement.getState().remoteBots[JSON.stringify(['local', 'p'])]).toEqual([
    { workerId: 'studio', projectId: 'sp', botId: 'finch', name: 'Finch' },
  ]);
  expect(localStorage.getItem('mf:bot-placement')).not.toContain('Private plan');
  expect(getActiveDaemon().id).toBe('local');
});

it('keeps the newest answer about a bot elsewhere, and writes nothing when a worker sends no face', async () => {
  const bot = { workerId: 'studio', projectId: 'sp', botId: 'finch', name: 'Finch', face: 'dash' } as const;
  addRemoteBot({ workerId: 'local', projectId: 'p' }, bot);
  const answers: ((bot: object) => void)[] = [];
  vi.stubGlobal('fetch', () => {
    return new Promise((resolve) => answers.push((sent) => resolve(reply({ bots: [{ id: 'finch', ...sent }] }))));
  });
  const studio = await workerApi('studio');
  const [older, newer, faceless] = [studio.directory('sp'), studio.directory('sp'), studio.directory('sp')];
  answers[1]!({ name: 'Wren', face: 'nova' });
  await newer;
  answers[0]!({ name: 'Finch', face: 'dash' });
  await older;
  const kept = usePlacement.getState();
  expect(Object.values(kept.remoteBots).flat()).toEqual([{ ...bot, name: 'Wren', face: 'nova' }]);
  answers[2]!({ name: 'Wren' });
  await faceless;
  expect(usePlacement.getState()).toBe(kept);
});

it('opens a bot without a project on another worker without a project link', async () => {
  await readProjectless('studio');
  const finch = { workerId: 'studio', projectId: 'mainframe-no-project', botId: 'other-finch', name: 'Finch' };
  expect(useProjectless.getState().studio).toEqual([finch]);
  const opened = openRemoteBot(finch, { workerId: 'local', projectId: 'second' }, home().switchToWorker);
  await expect(opened).resolves.toMatchObject({ projectId: 'mainframe-no-project', chatId: 'c-finch' });
});

it('does not open a stale row after the worker project changed', async () => {
  const prior = { workerId: 'studio', projectId: 'sp', botId: 'coordinator', name: 'Coordinator' };
  confirmWorkerBinding({ originWorkerId: 'local', originProjectId: 'p', workerId: 'studio' }, 'other');
  await expect(openRemoteBot(prior, { workerId: 'local', projectId: 'p' }, home().switchToWorker)).rejects.toThrow(
    'link changed',
  );
  expect(worker.calls.some((c) => c.includes('/conversation'))).toBe(false);
  expect(getActiveDaemon().id).toBe('local');
});
