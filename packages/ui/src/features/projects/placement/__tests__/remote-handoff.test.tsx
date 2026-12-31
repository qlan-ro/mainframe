import { fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DaemonTarget, HandoffProposal } from '@qlan-ro/mainframe-types';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { daemonTarget, useRemoteDaemons } from '@/features/daemon/use-daemon-registry';
import { confirmWorkerBinding, forgetWorkerBinding } from '@/features/sessions/run-on/worker-bindings';
import { followWorker, resetWorkerRetries } from '@/features/sessions/runtime/worker-feed';
import { useWorkerSessions } from '@/features/sessions/runtime/worker-sessions';
import { writeGlobalMemory } from '../../../my-work/my-work-storage';
import { useDirectory } from '../../bot-listings';
import { memoryKey } from '../../PrivateMemory';
import { getTurnContext } from '../../turn-context';
import { HandoffProposals } from '../../consults/HandoffProposals';
import { useConsultLinks } from '../consult-links';
import { addRemoteBot, originKey, readPlacement, usePlacement } from '../placement-store';
import { approveRemoteHandoff, declineRemoteHandoff, isRemoteProposal, type RemoteProposal } from '../remote-handoff';

vi.mock('@/lib/host', () => ({
  getHost: () => ({
    daemons: {
      list: async () => [
        { id: 'studio', kind: 'remote', label: 'Studio', host: 'studio.example' },
        { id: 'laptop', kind: 'remote', label: 'Laptop', host: 'laptop.example' },
      ],
      getToken: async () => 'studio-token',
    },
  }),
}));
vi.mock('@/features/chat/runtime/chat-extras', () => ({ useChatExtrasSelector: () => false }));

const MAC: DaemonTarget = { id: 'local', kind: 'local', label: 'This Mac', baseUrl: 'http://mac', token: null };
const HOME = { workerId: 'local', projectId: 'p', chatId: 'home-here' };
const BINDING = { originWorkerId: 'local', originProjectId: 'p', workerId: 'studio' };
const proposal = (): HandoffProposal => ({
  id: 'h1',
  botId: 'finch',
  name: 'Finch',
  question: 'Is the total right?',
  status: 'pending',
  chatId: null,
  elsewhere: { workerId: 'studio', workerName: 'Studio', projectId: 'sp' },
});

/** The coordinator's worker keeps the proposal; the bot's worker runs each request ID once. */
const mac = { row: proposal(), calls: [] as string[], dropReport: false };
const studio = {
  online: true,
  home: 'home-there',
  bots: [
    { id: 'coordinator', name: 'Coordinator', coordinator: true, shared: false },
    { id: 'finch', name: 'Finch', coordinator: false, shared: false },
  ],
  projectless: [] as object[],
  runs: new Map<string, { homeChatId: string }>(),
  dropAnswer: false,
  asked: [] as Record<string, unknown>[],
};
const reply = (data: unknown) => Response.json({ success: true, data });
const refuse = (status: number, error: string) => Response.json({ success: false, error }, { status });

function onMac(path: string, body: Record<string, string & boolean>): Response {
  const step = path.split('/').pop()!;
  if (step === 'handoffs') return reply([mac.row]);
  mac.calls.push(step);
  const elsewhere = mac.row.elsewhere!;
  if (step === 'approve' && !elsewhere.homeChatId) {
    const from = { ...elsewhere, homeChatId: body.remoteHomeChatId };
    mac.row = { ...mac.row, status: 'approved', messageId: body.messageId, elsewhere: from };
  }
  if (step === 'started') {
    if (mac.dropReport) throw new TypeError('Failed to fetch');
    mac.row = { ...mac.row, chatId: mac.row.chatId ?? body.chatId! };
  }
  if (step === 'decline') {
    if (mac.row.status === 'approved' && !body.neverStarted) return refuse(409, 'Finch may already have it.');
    mac.row = { ...mac.row, status: 'declined' };
  }
  return reply(mac.row);
}

function onStudio(path: string, body: Record<string, string>): Response {
  if (path === '/api/projects') return reply([{ id: 'sp', name: 'Storefront', available: true }]);
  if (path === '/api/chats') return reply([]);
  if (path === '/api/projects/sp/bots') return reply({ bots: studio.bots });
  if (path === '/api/projects/mainframe-no-project/bots') return reply({ bots: studio.projectless });
  if (path.endsWith('/coordinator/conversation')) return reply({ id: studio.home });
  if (path.endsWith('/consults'))
    return reply([...studio.runs.keys()].map((requestId) => ({ botId: 'finch', requestId, chatId: 'run-1' })));
  if (!path.endsWith('/finch/consult')) return refuse(404, 'Not found');
  studio.asked.push(body);
  const known = studio.runs.get(body.requestId!);
  if (known && known.homeChatId !== body.homeChatId) return refuse(409, 'Used for a different consult');
  studio.runs.set(body.requestId!, { homeChatId: body.homeChatId! });
  if (studio.dropAnswer) throw new TypeError('Failed to fetch');
  return reply({ chatId: 'run-1' });
}

beforeEach(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  useConsultLinks.setState({ byHome: {} });
  useWorkerSessions.setState({ workers: {} });
  Object.assign(mac, { row: proposal(), calls: [], dropReport: false });
  Object.assign(studio, {
    online: true,
    home: 'home-there',
    projectless: [],
    runs: new Map(),
    dropAnswer: false,
    asked: [],
  });
  resetWorkerRetries();
  setActiveDaemon(MAC);
  confirmWorkerBinding(BINDING, 'sp');
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const { origin, hostname, pathname } = new URL(url);
    const body = init.body ? JSON.parse(init.body as string) : {};
    if (origin === 'http://mac') return onMac(pathname, body);
    if (hostname === 'laptop.example' || !studio.online) throw new TypeError('Failed to fetch');
    return onStudio(pathname, body);
  });
  renderHook(() => useRemoteDaemons());
  await waitFor(async () => expect(await daemonTarget('studio')).toBeDefined());
});
afterEach(() => {
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const row = (): RemoteProposal => {
  if (!isRemoteProposal(mac.row)) throw new Error('Not a remote proposal');
  return mac.row;
};
const started = vi.fn();
const show = () =>
  render(
    <HandoffProposals port={1} home={HOME} coordinator="Coordinator" started={started} lastMessageId={() => 'm4'} />,
  );

it('asks the bot on its own worker once the person approves, with the project’s rules and no memory', async () => {
  localStorage.setItem('mf:local-knowledge:[null,"local","p"]', '["Launch is on 14 March"]');
  writeGlobalMemory(null, 'Prefers metric units');
  localStorage.setItem(memoryKey(null, 'p'), 'Launches in May');
  show();
  expect(await screen.findByText('Private · Studio')).toBeVisible();
  expect(studio.asked).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: 'Approve once' }));
  const link = { workerId: 'studio', projectId: 'sp', homeChatId: 'home-there', botId: 'finch', chatId: 'run-1' };
  await waitFor(() =>
    expect(started).toHaveBeenCalledWith(expect.objectContaining({ chatId: 'run-1', messageId: 'm4', link })),
  );
  expect(studio.asked).toEqual([
    {
      requestId: 'handoff:h1',
      homeChatId: 'home-there',
      question: 'Is the total right?',
      projectKnowledge: ['Launch is on 14 March'],
    },
  ]);
  expect(mac.calls).toEqual(['approve', 'started']);
  expect(screen.queryByTestId('handoff-h1')).toBeNull();
});

it('starts one run for two windows, a lost answer and a restart', async () => {
  const before = row();
  studio.dropAnswer = true;
  const failed = await Promise.allSettled([
    approveRemoteHandoff(HOME, before, 'm4'),
    approveRemoteHandoff(HOME, before, 'm5'),
  ]);
  expect(failed.map((one) => (one.status === 'rejected' ? (one.reason as Error).message : 'done'))).toEqual(
    Array(2).fill('Studio didn’t confirm the question. Try again: it won’t be asked twice.'),
  );
  // After the restart only the workers know, and Studio has another coordinator conversation by now.
  useConsultLinks.setState({ byHome: {} });
  Object.assign(studio, { dropAnswer: false, home: 'a-newer-home' });
  mac.dropReport = true;
  await expect(approveRemoteHandoff(HOME, row())).rejects.toThrow();
  mac.dropReport = false;
  expect(await approveRemoteHandoff(HOME, row())).toMatchObject({
    status: 'approved',
    chatId: 'run-1',
    messageId: 'm4',
  });
  expect([...studio.runs]).toEqual([['handoff:h1', { homeChatId: 'home-there' }]]);
});

it('says the worker is offline, records nothing and can be approved when it is back', async () => {
  studio.online = false;
  const entry = { items: [], projects: [], bots: {}, online: false };
  useWorkerSessions.setState({ workers: { studio: entry } });
  show();
  expect(await screen.findByText('Studio is offline. Approve this when it’s back.')).toBeVisible();
  await expect(approveRemoteHandoff(HOME, row())).rejects.toThrow('Studio is offline or unreachable.');
  expect(mac.calls).toEqual([]);
  studio.online = true;
  expect(await approveRemoteHandoff(HOME, row())).toMatchObject({ chatId: 'run-1' });
});

it.each([
  ['a removed bot', () => void (studio.bots = studio.bots.slice(0, 1)), 'Finch is no longer a private bot on Studio.'],
  ['a device that never linked that project', () => forgetWorkerBinding(BINDING), 'Approve it on the one you wrote'],
])('refuses %s before anything is recorded', async (_case, change, message) => {
  const { bots } = studio;
  change();
  await expect(approveRemoteHandoff(HOME, row())).rejects.toThrow(message);
  studio.bots = bots;
  expect([mac.calls, studio.asked]).toEqual([[], []]);
  expect(await declineRemoteHandoff(HOME, row())).toMatchObject({ status: 'declined' });
});

it('no longer names a bot once its worker says it was removed', async () => {
  addRemoteBot(HOME, { workerId: 'studio', projectId: 'sp', botId: 'finch', name: 'Finch' });
  const { bots } = studio;
  studio.bots = bots.slice(0, 1);
  await expect(approveRemoteHandoff(HOME, row())).rejects.toThrow('Finch is no longer');
  studio.bots = bots;
  expect(usePlacement.getState().remoteBots[originKey(HOME)]).toEqual([]);
});

it('declines an approved question only when its worker never got it', async () => {
  const approve = { status: 'approved' as const, elsewhere: { ...proposal().elsewhere!, homeChatId: 'home-there' } };
  mac.row = { ...proposal(), ...approve };
  studio.online = false;
  await expect(declineRemoteHandoff(HOME, row())).rejects.toThrow('may already have the question for Finch');
  studio.online = true;
  studio.runs.set('handoff:h1', { homeChatId: 'home-there' });
  expect(await declineRemoteHandoff(HOME, row())).toMatchObject({ status: 'approved', chatId: 'run-1' });
  studio.runs.clear();
  mac.row = { ...proposal(), ...approve };
  expect(await declineRemoteHandoff(HOME, row())).toMatchObject({ status: 'declined', chatId: null });
});

/** What the turn of the project's coordinator on This Mac says about bots elsewhere. */
function coordinatorTurn(chatId = 'home-here') {
  const bots = [{ id: 'coordinator', name: 'Coordinator', coordinator: true, chatId: 'home-here' }];
  useDirectory.setState({ entries: new Map([['p', { data: { bots } as never, loading: false }]]) });
  return getTurnContext(chatId, { id: chatId, projectId: 'p', noProject: false, temporary: false });
}
const finch = { workerId: 'studio', projectId: 'sp', botId: 'finch', name: 'Finch' };
const linter = { workerId: 'studio', projectId: 'mainframe-no-project', botId: 'lint', name: 'Linter' };
const onStudioNow = [finch, linter].map((bot) => ({ ...bot, workerName: 'Studio' }));

it('tells a coordinator whom it can propose elsewhere while another paired worker is unreachable', async () => {
  // What an older app saved of a bot for all projects, whose copy in the project is gone since.
  const copy = { ...finch, botId: 'lint-copy', name: 'Linter', personal: true };
  localStorage.setItem('mf:bot-placement', JSON.stringify({ remoteBots: { [originKey(HOME)]: [copy] } }));
  usePlacement.setState(readPlacement(), true);
  addRemoteBot(HOME, finch);
  addRemoteBot(HOME, { workerId: 'unpaired', projectId: 'x', botId: 'gone', name: 'Gone' });
  studio.projectless = [{ id: 'lint', name: 'Linter', coordinator: false, shared: false }];
  const stops = ['laptop', 'studio'].map(followWorker);
  await waitFor(() => expect(useWorkerSessions.getState().workers.studio?.online).toBe(true));
  stops.forEach((stop) => stop());
  expect(await coordinatorTurn()).toEqual({ remoteSpecialists: onStudioNow });
  expect(await coordinatorTurn('another-chat')).toBeUndefined();
  setActiveDaemon({ ...MAC, id: 'workspace:w1', kind: 'remote', label: 'Team server', token: 't' });
  expect(await coordinatorTurn()).toBeUndefined();
});

it('still has the names and faces of the bots of a worker that is offline after a restart', async () => {
  usePlacement.setState(readPlacement(), true);
  addRemoteBot(HOME, finch);
  studio.projectless = [{ id: 'lint', name: 'Linter', coordinator: false, shared: false, face: 'nova' }];
  const stop = followWorker('studio');
  await waitFor(() => expect(useWorkerSessions.getState().workers.studio?.online).toBe(true));
  stop();
  await vi.runOnlyPendingTimersAsync();
  studio.online = false;
  vi.resetModules();
  const [restarted, daemons, sessions, feed] = await Promise.all([
    import('../mac-bots'),
    import('@/features/daemon/use-daemon-registry'),
    import('@/features/sessions/runtime/worker-sessions'),
    import('@/features/sessions/runtime/worker-feed'),
  ]);
  await daemons.reloadRemoteDaemons();
  const stopAgain = feed.followWorker('studio');
  await waitFor(() => expect(sessions.useWorkerSessions.getState().workers.studio?.unasked).toBe(false));
  stopAgain();
  expect(restarted.knownRemoteBots(HOME)).toEqual([finch, { ...linter, face: 'nova' }]);
});
