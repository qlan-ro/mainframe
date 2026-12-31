import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DaemonTarget, DisplayMessage } from '@qlan-ro/mainframe-types';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { openSessionOn } from '@/lib/session-nav';
import { daemonTarget, useRemoteDaemons } from '@/features/daemon/use-daemon-registry';
import { openSession } from '@/features/sessions/open-session';
import { confirmWorkerBinding } from '@/features/sessions/run-on/worker-bindings';
import { ConsultRefused } from '@/features/chat/composer/bot-mentions';
import { askingHome, useConsultLinks } from '../consult-links';
import { consultAnswer, useRemoteAnswer } from '../remote-answer';
import { loadRemoteConsults, sendRemoteConsult } from '../remote-consult';

const pairing = { token: 'studio-token' };
vi.mock('@/lib/host', () => ({
  getHost: () => ({
    daemons: {
      list: async () => [{ id: 'studio', kind: 'remote', label: 'Studio', host: 'studio.example' }],
      getToken: async () => pairing.token,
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
const HOME = { workerId: 'local', projectId: 'p', chatId: 'home-here' };
const FINCH = { workerId: 'studio', projectId: 'sp', botId: 'finch', name: 'Finch' };
const bots = [
  { id: 'coordinator', name: 'Coordinator', coordinator: true, shared: false },
  { id: 'finch', name: 'Finch', coordinator: false, shared: false },
];
const worker = {
  online: true,
  dropConsult: false,
  running: false,
  calls: [] as string[],
  bodies: [] as unknown[],
  messages: [] as DisplayMessage[],
  localCalls: 0,
};

function reply(data: unknown, status = 200) {
  return new Response(JSON.stringify(status === 200 ? { success: true, data } : { error: 'Not found' }), { status });
}

function route(method: string, path: string): Response {
  if (path === '/api/projects') return reply([{ id: 'sp', name: 'Northwind', available: true }]);
  if (path === '/api/projects/sp/bots') return reply({ bots });
  if (path === '/api/projects/sp/bots/coordinator/conversation') return reply({ id: 'home-there' });
  if (path === '/api/projects/sp/bots/finch/consult' && method === 'POST') return reply({ chatId: 'consult-1' });
  if (path === '/api/projects/sp/bots/consults')
    return reply([
      { botId: 'finch', name: 'Finch', chatId: 'consult-1', question: 'Is the date right?' },
      { botId: 'finch', name: 'Finch', chatId: 'asked-on-studio', question: 'Not from this Home' },
    ]);
  if (path === '/api/chats/consult-1/messages') return reply({ messages: worker.messages });
  if (path === '/api/chats/consult-1') return reply({ id: 'consult-1', projectId: 'sp', isRunning: worker.running });
  return reply(null, 404);
}

beforeEach(async () => {
  localStorage.clear();
  useConsultLinks.setState({ byHome: {} });
  pairing.token = 'studio-token';
  Object.assign(worker, {
    online: true,
    dropConsult: false,
    running: false,
    calls: [],
    bodies: [],
    messages: [],
    localCalls: 0,
  });
  setActiveDaemon(LOCAL);
  confirmWorkerBinding({ originWorkerId: 'local', originProjectId: 'p', workerId: 'studio' }, 'sp');
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const { origin, pathname } = new URL(url);
    if (origin !== STUDIO) {
      worker.localCalls++;
      throw new TypeError('Failed to fetch');
    }
    const method = init.method ?? 'GET';
    if (!worker.online) throw new TypeError('Failed to fetch');
    worker.calls.push(`${method} ${pathname}`);
    if (init.body) worker.bodies.push(JSON.parse(init.body as string));
    // The worker received it, and its answer got lost.
    if (worker.dropConsult && pathname.endsWith('/consult')) throw new TypeError('Failed to fetch');
    return route(method, pathname);
  });
  renderHook(() => useRemoteDaemons());
  await waitFor(async () => expect(await daemonTarget('studio')).toBeDefined());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(openSessionOn).mockReset();
});

const consults = () => worker.calls.filter((c) => c.endsWith('/consult'));

it('sends what every bot of the project knows along with the question', async () => {
  localStorage.setItem('mf:local-knowledge:[null,"local","p"]', '["Launch is on 14 March"]');
  await sendRemoteConsult(HOME, FINCH, 'Is the date right?');
  expect(worker.bodies[worker.bodies.length - 1]).toMatchObject({
    projectKnowledge: ['Launch is on 14 March'],
  });
});

it('ensures the Home on the worker, sends only the question there and keeps only ids here', async () => {
  const row = await sendRemoteConsult(HOME, FINCH, 'Is the date right?');

  expect(worker.calls).toContain('POST /api/projects/sp/bots/coordinator/conversation');
  expect(worker.bodies[worker.bodies.length - 1]).toEqual({
    requestId: expect.any(String),
    homeChatId: 'home-there',
    question: 'Is the date right?',
  });
  expect(worker.localCalls).toBe(0);
  expect(row).toMatchObject({ name: 'Finch', chatId: 'consult-1', link: { workerId: 'studio' } });
  expect(JSON.parse(localStorage.getItem('mf:remote-consults') ?? '{}')).toEqual({
    [JSON.stringify(['local', 'p', 'home-here'])]: [
      { workerId: 'studio', projectId: 'sp', homeChatId: 'home-there', botId: 'finch', chatId: 'consult-1' },
    ],
  });
});

it.each([
  ['a draft', () => sendRemoteConsult(HOME, FINCH, 'Check it', { projectId: 'p', origin: 'o', id: 'd', revision: 1 })],
  ['an offline worker', () => ((worker.online = false), sendRemoteConsult(HOME, FINCH, 'Check it'))],
  ['a project not linked to this one', () => sendRemoteConsult(HOME, { ...FINCH, projectId: 'other' }, 'Check it')],
])('keeps the consult unsent for %s and runs nothing here', async (_case, send) => {
  await expect(send()).rejects.toBeInstanceOf(ConsultRefused);
  expect(consults()).toEqual([]);
  expect(worker.localCalls).toBe(0);
  expect(useConsultLinks.getState().byHome).toEqual({});
});

it('retries an unconfirmed send with the same request, and refuses once the pairing changed', async () => {
  const sent = () =>
    worker.bodies.filter((b): b is { requestId: string; question: string } => 'requestId' in Object(b));
  worker.dropConsult = true;
  await expect(sendRemoteConsult(HOME, FINCH, 'Same question')).rejects.toBeInstanceOf(ConsultRefused);
  worker.dropConsult = false;
  await sendRemoteConsult(HOME, FINCH, 'Same question');
  const [first, retry] = sent();
  expect(retry?.requestId).toBe(first?.requestId);

  worker.dropConsult = true;
  await expect(sendRemoteConsult(HOME, FINCH, 'Another question')).rejects.toBeInstanceOf(ConsultRefused);
  worker.dropConsult = false;
  pairing.token = 'new-token';
  await expect(sendRemoteConsult(HOME, FINCH, 'Another question')).rejects.toThrow(/connection changed/);
  expect(sent().map((b) => b.question)).toEqual(['Same question', 'Same question', 'Another question']);
});

it('restores only the consults this Home sent, and names a worker that is offline', async () => {
  await sendRemoteConsult(HOME, FINCH, 'Is the date right?');
  const { rows } = await loadRemoteConsults(HOME);
  expect(rows.map((r) => [r.chatId, r.question, r.link.workerId])).toEqual([
    ['consult-1', 'Is the date right?', 'studio'],
  ]);

  worker.online = false;
  expect(await loadRemoteConsults(HOME)).toEqual({ rows: [], unavailable: ['Studio'] });
  expect(await loadRemoteConsults({ ...HOME, chatId: 'other-home' })).toEqual({ rows: [], unavailable: [] });
});

it('opens the consult on its worker and leads back to the Home that asked', async () => {
  await sendRemoteConsult(HOME, FINCH, 'Is the date right?');
  const switchToWorker = async (id: string) => setActiveDaemon((await daemonTarget(id))!);
  await openSession({ workerId: 'studio', projectId: 'sp', chatId: 'consult-1' }, switchToWorker, () => true);
  expect(getActiveDaemon().id).toBe('studio');
  expect(openSessionOn).toHaveBeenCalledExactlyOnceWith('studio', 'consult-1', expect.any(Function));
  expect(askingHome(useConsultLinks.getState().byHome, 'studio', 'consult-1')).toEqual(HOME);
  expect(askingHome(useConsultLinks.getState().byHome, 'local', 'consult-1')).toBeUndefined();
  await expect(
    openSession({ workerId: 'studio', projectId: 'other', chatId: 'consult-1' }, switchToWorker, () => true),
  ).rejects.toThrow(/didn’t confirm/);
});

const message = (type: DisplayMessage['type'], text: string, extra = {}): DisplayMessage => ({
  id: text,
  chatId: 'c',
  type,
  timestamp: '',
  content: [{ type: 'text', text, ...extra }],
});

it('keeps what the bot already said while its worker is away, and carries on when it is back', async () => {
  vi.useFakeTimers();
  try {
    const link = { workerId: 'studio', projectId: 'sp', homeChatId: 'home-there', botId: 'finch', chatId: 'consult-1' };
    const settle = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    Object.assign(worker, { running: true, messages: [message('user', 'q'), message('assistant', 'So far.')] });
    const { result } = renderHook(() => useRemoteAnswer(link));
    await settle(0);
    expect(result.current).toMatchObject({ answer: 'So far.', status: 'Working…' });

    worker.online = false;
    await settle(5000);
    expect(result.current).toMatchObject({ answer: 'So far.', status: 'Studio is offline. The answer stays there.' });

    const done = [...worker.messages, message('assistant', 'The date is right.')];
    Object.assign(worker, { online: true, running: false, messages: done });
    await settle(5000);
    expect(result.current).toEqual({ answer: 'So far.\n\nThe date is right.', settled: true });
  } finally {
    vi.useRealTimers();
  }
});

it('credits the first answer of the consult and nothing after it', () => {
  expect(
    consultAnswer([
      message('user', 'question'),
      message('assistant', 'The date is right.'),
      message('assistant', 'subagent note', { parentToolUseId: 't' }),
      message('assistant', 'Ship it.'),
      message('user', 'follow-up'),
      message('assistant', 'later'),
    ]),
  ).toEqual({ text: 'The date is right.\n\nShip it.', failed: false });
  expect(consultAnswer([message('user', 'q'), message('error', 'boom')])).toEqual({ text: '', failed: true });
});
