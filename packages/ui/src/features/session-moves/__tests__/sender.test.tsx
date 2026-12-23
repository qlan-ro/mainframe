/** What the sender's app does by itself while an offer is out: only the network is fake. */
import { act } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useNeedsYouOnScreen } from '../../needs-you/on-screen';
import { rememberWorkspace } from '../../project-workers/known-workspaces';
import { fakeCloud } from './fake-cloud';
import { cloudProject, grantOf, offerOf, untrusted } from './hand-off-fixtures';
import { show, signIn } from './hand-off-harness';
import { senderWorker } from './person-worker';

const fake = vi.hoisted(() => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
const paired = [{ id: 'studio', label: 'Studio server' }];
vi.mock('@/lib/toast', () => ({ mfToast: fake.toast }));
vi.mock('../../daemon/use-daemon-registry', () => ({
  useRemoteDaemons: () => paired,
  peekRemoteDaemons: () => paired,
  daemonTarget: async (id: string) => ({ id, kind: 'remote', label: id, baseUrl: `http://${id}`, token: 't' }),
}));

const { OfferSync } = await import('../OfferSync');
const MAC = 'http://127.0.0.1:0';
const STUDIO = 'http://studio';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

/** The files are on the paired server while the app has This Mac open. */
async function start(cloud: ReturnType<typeof fakeCloud>, studio = senderWorker(STUDIO, offerOf())) {
  const mac = senderWorker(MAC, null);
  const network = await signIn(cloud, { ...mac.routes, ...studio.routes });
  const view = show(<OfferSync />);
  await pass(0);
  const to = (path: string) => network.calls.filter((call) => call.key.endsWith(path));
  const polls = () => cloud.calls.filter((call) => call.method === 'POST' && call.path.endsWith('/source'));
  return { studio, network, view, to, polls };
}

it('gives a waiting stream to the worker that has the files, and to no other', async () => {
  const cloud = fakeCloud([offerOf()]);
  const { to, polls } = await start(cloud);
  expect(polls().map((call) => call.body)).toEqual([{ publicKey: `key of ${STUDIO}`, state: 'waiting' }]);
  expect(to('/offer/serve')).toEqual([]);

  const accepted = offerOf({ status: 'accepted', decidedAt: '2026-12-23T10:00:00.000Z' });
  const grant = grantOf(accepted, 'olivia-key');
  cloud.state.offers = [accepted];
  cloud.state.waiting = [grant];
  await pass(5000);
  const served = to('/offer/serve');
  expect(served.map(({ origin, body }) => ({ origin, body }))).toEqual([
    { origin: STUDIO, body: { offerId: 'o1', decidedAt: accepted.decidedAt, grant } },
  ]);
});

it('stays offline for the recipient while the worker with the files doesn’t answer', async () => {
  const { studio, polls } = await start(fakeCloud([offerOf()]));
  studio.state.offline = true;
  await pass(16_000);
  expect(polls()).toHaveLength(1);
  studio.state.offline = false;
  await pass(5000);
  expect(polls()).toHaveLength(2);
});

it('leaves a device that has to be checked to the banner', async () => {
  const accepted = offerOf({ status: 'accepted', decidedAt: 'then' });
  const cloud = fakeCloud([accepted]);
  cloud.state.waiting = [grantOf(accepted, 'olivia-key')];
  const studio = senderWorker(STUDIO, accepted);
  studio.routes[`POST ${STUDIO}/api/chats/c1/move/offer/serve`] = untrusted('unverified');
  const { to, polls } = await start(cloud, studio);
  await pass(5000);
  expect(to('/offer/serve')).toHaveLength(1);
  expect(polls()).toHaveLength(2);
  expect(fake.toast.error).not.toHaveBeenCalled();
});

it('makes the original read-only once the recipient has it, even if its agent is busy at first', async () => {
  const cloud = fakeCloud([offerOf({ status: 'completed', decidedAt: 'then' })]);
  const studio = senderWorker(STUDIO, offerOf());
  studio.state.busy = true;
  const { to } = await start(cloud, studio);
  expect(to('/offer/complete')).toHaveLength(1);
  studio.state.busy = false;
  await pass(16_000);
  expect(to('/offer/complete').map((call) => call.body)).toEqual([{ offerId: 'o1' }, { offerId: 'o1' }]);
  await pass(30_000);
  expect(to('/offer/complete')).toHaveLength(2);
  expect(to('/offer/release')).toEqual([]);
});

it.each(['withdrawn', 'declined', 'expired'] as const)('drops the files of a %s offer', async (status) => {
  const { to } = await start(fakeCloud([offerOf({ status })]));
  expect(to('/offer/release').map(({ origin, body }) => ({ origin, body }))).toEqual([
    { origin: STUDIO, body: { offerId: 'o1' } },
  ]);
  expect(to('/offer/complete')).toEqual([]);
});

it('keeps the files of an offer this account has no part in, and asks about it once', async () => {
  const cloud = fakeCloud([]);
  const { to, polls } = await start(cloud);
  await pass(40_000);
  expect([...to('/offer/release'), ...to('/offer/complete'), ...polls()]).toEqual([]);
  expect(cloud.calls.filter(({ path }) => path.endsWith('/handoffs/o1'))).toHaveLength(1);
});

it.each([
  ['withdrawn', '/offer/release'],
  ['completed', '/offer/complete'],
] as const)('settles a %s offer after its sender lost the project', async (status, step) => {
  const cloud = fakeCloud([]);
  cloud.state.unlisted = [offerOf({ status })];
  const { studio, to } = await start(cloud);
  expect(to(step).map(({ origin, body }) => ({ origin, body }))).toEqual([{ origin: STUDIO, body: { offerId: 'o1' } }]);
  expect(studio.state.outgoing).toEqual([]);
});

it('lets go of the files once the project was deleted in Cloud', async () => {
  const cloud = fakeCloud([]);
  cloud.state.projectDeleted = true;
  const { to } = await start(cloud);
  expect(to('/offer/release').map((call) => call.body)).toEqual([{ offerId: 'o1' }]);
});

it('takes a chat back whose project or conversation was removed here, and sends nothing', async () => {
  const accepted = offerOf({ status: 'accepted', decidedAt: 'then' });
  const cloud = fakeCloud([accepted]);
  cloud.state.waiting = [grantOf(accepted, 'olivia-key')];
  await start(cloud, senderWorker(STUDIO, accepted, { chatDeleted: true }));
  expect(cloud.log).toEqual(['cloud withdraw', 'worker release']);
  expect(cloud.state.offers[0]!.status).toBe('withdrawn');
});

it('keeps a project worker online for the recipient after its owner went back to This Mac', async () => {
  vi.stubEnv('VITE_MAINFRAME_WORKER_DOMAIN', 'workers.example');
  const cloud = fakeCloud([offerOf()]);
  const server = { id: 'w1', projectId: cloudProject.id, workspaceId: 'team', name: 'Team server' };
  cloud.state.workers = [server];
  const TEAM = 'https://7465616d.workers.example';
  const team = senderWorker(TEAM, offerOf());
  const mac = senderWorker(MAC, null);
  const studio = senderWorker(STUDIO, null);
  await signIn(cloud, { ...mac.routes, ...studio.routes, ...team.routes });
  rememberWorkspace(server);
  show(<OfferSync />);
  await pass(16_000);
  const polls = cloud.calls.filter((call) => call.method === 'POST' && call.path.endsWith('/source'));
  expect(polls.map((call) => call.body)).toEqual(Array(4).fill({ publicKey: `key of ${TEAM}`, state: 'waiting' }));
  expect(cloud.calls.filter(({ path }) => path.endsWith('/access'))).toHaveLength(1);
});

it('tells the worker about an offer whose creation it never heard of, before it serves', async () => {
  const cloud = fakeCloud([offerOf()]);
  await start(cloud, senderWorker(STUDIO, offerOf(), { offerId: null }));
  expect(cloud.log).toEqual(['worker sent', 'cloud POST source']);
});

it('stops when the person signs out', async () => {
  const cloud = fakeCloud([offerOf()]);
  const { network, view } = await start(cloud);
  view.unmount();
  const before = [network.calls.length, cloud.calls.length];
  await pass(20_000);
  expect([network.calls.length, cloud.calls.length]).toEqual(before);
});

function Home({ shown }: { shown: boolean }) {
  useNeedsYouOnScreen(shown);
  return <OfferSync />;
}

it.each([
  ['says that an offer arrived', false, 1],
  ['leaves an offer to Needs you while that is on screen', true, 0],
])('%s', async (_, shown, toasts) => {
  const cloud = fakeCloud([], 'm-ana');
  await signIn(cloud);
  show(<Home shown={shown} />);
  await pass(0);
  cloud.state.offers = [offerOf({ ownerId: 'm-olivia', recipientId: 'm-ana' })];
  await pass(31_000);
  expect(fake.toast.info).toHaveBeenCalledTimes(toasts);
});
