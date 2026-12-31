import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DaemonTarget, GitCheckoutStatus } from '@qlan-ro/mainframe-types';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { confirmWorkerBinding } from '@/features/sessions/run-on/worker-bindings';
import { ConsultRefused } from '@/features/chat/composer/bot-mentions';
import { answerWorkerProject } from '../choose-project';
import { useConsultLinks } from '../consult-links';
import { isMacBuild, sendMacBuild, type BuildPrompts, type BuildReview } from '../mac-build';
import { linkMacProject, macSpecialists } from '../mac-bots';
import { useMacBuild } from '../use-mac-build';
import { ConsultReceipt } from '../../consults/ConsultReceipt';

const LOCAL: DaemonTarget = {
  id: 'local',
  kind: 'local',
  label: 'This Mac',
  baseUrl: 'http://127.0.0.1:1',
  token: null,
};
const STUDIO: DaemonTarget = {
  id: 'studio',
  kind: 'remote',
  label: 'Studio',
  baseUrl: 'https://studio.example',
  token: 'studio-token',
};
vi.mock('@/features/daemon/use-daemon-registry', () => ({
  daemonTarget: async (id: string) => ({ local: LOCAL, studio: STUDIO })[id],
  peekRemoteDaemons: () => [{ id: 'studio', kind: 'remote', label: 'Studio', host: 'studio.example' }],
}));

const HOME = { workerId: 'studio', projectId: 'sp', chatId: 'coordinator-home' };
const FINCH = { workerId: 'local', projectId: 'p', botId: 'finch', name: 'Finch' };
const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const checkout = (commit: string, uncommitted = 0): GitCheckoutStatus => ({
  isGitRepo: true,
  branch: 'main',
  commit,
  ahead: 0,
  behind: 0,
  uncommitted,
});
const bots = [
  { id: 'coordinator', name: 'Coordinator', coordinator: true, shared: false },
  { id: 'finch', name: 'Finch', coordinator: false, shared: false },
  { id: 'designer', name: 'Designer', coordinator: false, shared: true },
];

const mac = {
  online: true,
  checkout: checkout(A),
  /** Creates the child, then loses the reply. */
  dropReply: false,
  /** Loses the request before it reaches the Mac. */
  dropRequest: false,
  children: new Map<string, string>(),
  bodies: [] as unknown[],
};
const studio = { checkout: checkout(A) };

function reply(data: unknown, status = 200) {
  return new Response(JSON.stringify(status === 200 ? { success: true, data } : { error: 'Not found' }), { status });
}

function onMac(method: string, path: string, body: unknown): Response {
  if (path === '/api/projects') return reply([{ id: 'p', name: 'Northwind', available: true }]);
  if (path === '/api/projects/p/bots') return reply({ bots });
  if (path === '/api/projects/p/bots/coordinator/conversation') return reply({ id: 'mac-home' });
  if (path === '/api/projects/p/git/checkout') return reply(mac.checkout);
  if (path === '/api/projects/p/bots/consults')
    return reply([...mac.children.values()].map((chatId) => ({ botId: 'finch', name: 'Finch', chatId, question })));
  if (path === '/api/projects/p/bots/finch/consult' && method === 'POST') {
    const { requestId } = body as { requestId: string };
    mac.bodies.push(body);
    if (!mac.children.has(requestId)) mac.children.set(requestId, `child-${mac.children.size + 1}`);
    if (mac.dropReply) throw new TypeError('Failed to fetch');
    return reply({ chatId: mac.children.get(requestId) });
  }
  return reply(null, 404);
}

// Unsent builds are remembered per question for the app session: each test asks its own.
let asked = 0;
let question = '';

beforeEach(() => {
  question = `Build the iOS app on This Mac (${++asked})`;
  localStorage.clear();
  useConsultLinks.setState({ byHome: {} });
  Object.assign(mac, { online: true, checkout: checkout(A), dropReply: false, dropRequest: false, bodies: [] });
  mac.children = new Map();
  studio.checkout = checkout(A);
  setActiveDaemon(STUDIO);
  confirmWorkerBinding({ originWorkerId: 'studio', originProjectId: 'sp', workerId: 'local' }, 'p');
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const { origin, pathname } = new URL(url);
    const method = init.method ?? 'GET';
    const body: unknown = init.body ? JSON.parse(init.body as string) : undefined;
    if (origin === STUDIO.baseUrl)
      return pathname === '/api/projects/sp/git/checkout' ? reply(studio.checkout) : reply(null, 404);
    if (!mac.online || (mac.dropRequest && pathname.endsWith('/consult'))) throw new TypeError('Failed to fetch');
    return onMac(method, pathname, body);
  });
});

afterEach(() => vi.unstubAllGlobals());

function prompts(decisions: boolean[] = [], onWait: () => void = () => {}) {
  const reviews: BuildReview[] = [];
  const p: BuildPrompts & { reviews: BuildReview[]; waits: number } = {
    reviews,
    waits: 0,
    decide: async (review) => (reviews.push(review), decisions.shift() ?? false),
    retryLater: async () => {
      p.waits++;
      onWait();
    },
  };
  return p;
}

it.each([
  ['a diagnostic question', HOME, FINCH, 'why does the build script fail?', false],
  ['a polite request', HOME, FINCH, 'Could you please rebuild the iOS app?', true],
  ['a build of a Mac specialist from the server Home', HOME, FINCH, '@Finch build the iOS app', true],
  ['an ordinary question to the same specialist', HOME, FINCH, 'Is the release date right?', false],
  ['a build asked from a Home on This Mac', { ...HOME, workerId: 'local' }, FINCH, 'Build it', false],
  ['a build of a specialist on another server', HOME, { ...FINCH, workerId: 'studio' }, 'Build it', false],
])('treats %s as a Mac build: %s', (_case, home, bot, text, expected) => {
  expect(isMacBuild(home, bot, text)).toBe(expected);
});

it('lists This Mac’s private specialists only after the person links a project there', async () => {
  localStorage.clear();
  expect(await macSpecialists({ workerId: 'studio', projectId: 'sp' })).toEqual([]);
  const linked = linkMacProject({ workerId: 'studio', projectId: 'sp' }, 'Northwind');
  answerWorkerProject('p');
  expect(await linked).toBe('p');
  expect(await macSpecialists({ workerId: 'studio', projectId: 'sp' })).toEqual([FINCH]);
});

it('sends a build on matching clean checkouts at once, with only the question, and keeps the revision', async () => {
  const p = prompts();
  const row = await sendMacBuild(HOME, FINCH, question, p);

  expect(p.reviews).toEqual([]);
  expect(mac.bodies).toEqual([{ requestId: expect.any(String), homeChatId: 'mac-home', question }]);
  expect(row.link).toMatchObject({ workerId: 'local', chatId: 'child-1', build: { commit: A, uncommitted: 0 } });
  expect(row.link.build?.instead).toBeUndefined();
});

it.each([
  ['a different revision', () => (mac.checkout = checkout(B)), { commit: B, uncommitted: 0, instead: A }],
  ['local edits at the same revision', () => (mac.checkout = checkout(A, 3)), { commit: A, uncommitted: 3 }],
  ['edits on the asking side', () => (studio.checkout = checkout(A, 1)), { commit: A, uncommitted: 0 }],
])(
  'asks before building with %s, sends nothing on cancel and the Mac’s checkout on approval',
  async (_c, change, build) => {
    change();
    await expect(sendMacBuild(HOME, FINCH, question, prompts([false]))).rejects.toThrow(/cancelled/);
    expect(mac.bodies).toEqual([]);

    const p = prompts([true]);
    const row = await sendMacBuild(HOME, FINCH, question, p);
    expect(p.reviews).toHaveLength(1);
    expect(p.reviews[0]?.differences.length).toBeGreaterThan(0);
    expect(row.link.build).toEqual({ branch: 'main', ...build });
    expect(mac.bodies).toHaveLength(1);
  },
);

it('asks again when the Mac changes after the person chose, before anything is sent', async () => {
  mac.checkout = checkout(B);
  const p = prompts([true, false]);
  const decide = p.decide;
  p.decide = async (review) => {
    const answer = await decide(review);
    mac.checkout = checkout(B, 2);
    return answer;
  };
  await expect(sendMacBuild(HOME, FINCH, question, p)).rejects.toBeInstanceOf(ConsultRefused);
  expect(p.reviews.map((r) => r.changed)).toEqual([false, true]);
  expect(mac.bodies).toEqual([]);
});

it('waits for a sleeping Mac and asks again when it wakes on another revision (X21)', async () => {
  mac.online = false;
  const p = prompts([false], () => {
    mac.online = true;
    mac.checkout = checkout(B);
  });
  await expect(sendMacBuild(HOME, FINCH, question, p)).rejects.toThrow(/cancelled/);
  expect(p.waits).toBe(1);
  expect(p.reviews).toHaveLength(1);
  expect(mac.bodies).toEqual([]);
});

it('recovers the same child after a lost reply even when the checkout changed since', async () => {
  mac.dropReply = true;
  await expect(sendMacBuild(HOME, FINCH, question, prompts())).rejects.toThrow(/didn’t confirm/);
  mac.dropReply = false;
  mac.checkout = checkout(B, 4);

  const p = prompts();
  const row = await sendMacBuild(HOME, FINCH, question, p);
  expect(p.reviews).toEqual([]);
  expect(mac.children.size).toBe(1);
  expect(row.link).toMatchObject({ chatId: 'child-1', build: { commit: A, uncommitted: 0 } });
});

it('does not restart a build whose request was lost when the checkout changed: it asks first', async () => {
  mac.dropRequest = true;
  await expect(sendMacBuild(HOME, FINCH, question, prompts())).rejects.toThrow(/didn’t confirm/);
  mac.dropRequest = false;
  mac.checkout = checkout(B);

  const p = prompts([false]);
  await expect(sendMacBuild(HOME, FINCH, question, p)).rejects.toThrow(/cancelled/);
  expect(p.reviews.map((r) => r.changed)).toEqual([true]);
  expect(mac.children.size).toBe(0);
});

function Harness({ send }: { send: (s: ReturnType<typeof useMacBuild>['send']) => void }) {
  const build = useMacBuild('thread');
  return (
    <>
      <button onClick={() => send(build.send)}>Send</button>
      {build.panel}
    </>
  );
}

it('shows the checkout choice inline and builds the Mac’s checkout once the person picks it', async () => {
  mac.checkout = checkout(B);
  let sent: Promise<unknown> | undefined;
  render(<Harness send={(send) => (sent = send(HOME, FINCH, question))} />);
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));

  const review = await screen.findByRole('group', { name: 'Checkout review' });
  expect(review).toHaveTextContent('This Mac isn’t at the same checkout.');
  expect(mac.bodies).toEqual([]);
  fireEvent.click(screen.getByTestId('mac-build-use'));
  await act(async () => void (await sent));
  expect(mac.bodies).toHaveLength(1);
  expect(screen.queryByTestId('mac-build-review')).toBeNull();
});

it('lets the person cancel while waiting for This Mac', async () => {
  mac.online = false;
  let sent: Promise<unknown> | undefined;
  render(<Harness send={(send) => (sent = send(HOME, FINCH, question).catch((e: unknown) => e))} />);
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));

  await screen.findByTestId('mac-build-waiting');
  fireEvent.click(screen.getByTestId('mac-build-cancel'));
  await waitFor(async () => expect(await sent).toBeInstanceOf(ConsultRefused));
  expect(screen.queryByTestId('mac-build-waiting')).toBeNull();
  expect(mac.bodies).toEqual([]);
});

it('cancels the build if the draft changes before dispatch', async () => {
  const controller = new AbortController();
  const result = sendMacBuild(HOME, FINCH, question, { ...prompts(), signal: controller.signal });
  controller.abort();
  await expect(result).rejects.toThrow(/cancelled/);
  expect(mac.bodies).toEqual([]);
});

it('shows on the receipt the revision a build was sent against, and the one it replaced', () => {
  const link = {
    workerId: 'local',
    projectId: 'p',
    homeChatId: 'mac-home',
    botId: 'finch',
    chatId: 'child-1',
    build: { commit: B, branch: 'main', uncommitted: 2, instead: A },
  };
  const row = { botId: 'finch', name: 'Finch', chatId: 'child-1', question, link };
  render(<ConsultReceipt consult={row} history={[row]} select={() => {}} />);
  expect(screen.getByTestId('consult-build-revision')).toHaveTextContent(
    `Sent to build this Mac at ${B.slice(0, 12)} on main, 2 uncommitted files, chosen instead of ${A.slice(0, 12)}`,
  );
});
