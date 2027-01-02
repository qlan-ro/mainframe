import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CredentialRequest } from '@qlan-ro/mainframe-types';
import { resetHostForTesting } from '@/lib/host';
import { useSettingsStore } from '@/store/settings';
import { agentRequest, connect, FakeWorker, request } from '../../credentials/__tests__/fake-worker';
import { requestEnded, syncRequests } from '../../credentials/requests';
import { DaemonPortProvider } from '../../sessions/runtime/daemon-port-context';
import { useWaitingCount } from '../../sessions/sidebar/use-waiting-count';
import type { SessionItem } from '../../sessions/view-model/chat-to-thread-custom';
import { neededIn, needsYou } from '../needs-you';

const toast = vi.hoisted(() => ({ error: vi.fn() }));
const switchToThread = vi.hoisted(() => vi.fn());
vi.mock('@/lib/toast', () => ({ mfToast: toast }));
vi.mock('../../sessions/runtime/use-thread-items', () => ({ useThreadItems: () => [] }));
vi.mock('../../sessions/sidebar/use-open-worker-session', () => ({ useOpenWorkerSession: () => vi.fn() }));
vi.mock('../../daemon/active-daemon-context', () => ({ useDaemonSwitch: () => vi.fn() }));
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useAui: () => ({ threads: { switchToThread } }),
}));
vi.mock('@/app/ConnectionStatusContext', () => ({ useIsConnected: () => true }));

const { NeedsYouSection } = await import('../NeedsYouSection');
const { useNeedsYou } = await import('../use-needs-you');

function Needs({ project }: { project?: string }) {
  const all = useNeedsYou();
  const items = project ? neededIn(all, project, undefined, () => undefined) : all;
  return (
    <>
      <output>{useWaitingCount()}</output>
      <NeedsYouSection items={items} acrossProjects />
    </>
  );
}

interface Options {
  project?: string;
  approval?: boolean;
  id?: string;
  /** Why this Mac can’t approve. */
  refused?: string;
}

let worker: FakeWorker;
async function show(waiting: CredentialRequest[], options: Options = {}) {
  const app = connect(worker, { approval: options.approval, id: options.id });
  if (options.refused) app.check.mockRejectedValue({ code: options.refused, message: '' });
  worker.waiting = waiting;
  render(
    <DaemonPortProvider port={1}>
      <Needs project={options.project} />
    </DaemonPortProvider>,
  );
  await act(() => syncRequests());
  return app;
}
const rows = () => screen.queryAllByRole('listitem').map((row) => row.textContent);

beforeEach(() => {
  worker = new FakeWorker();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  resetHostForTesting();
});

it('lists a credential request until it is decided, and opens it in the approval window', async () => {
  const app = await show([agentRequest()]);
  expect(rows()).toEqual(['“Fix login” wants to use “Staging API”Waiting for your approvalWebsite']);
  expect(screen.getByRole('status')).toHaveTextContent('1');

  fireEvent.click(screen.getByTestId('needs-you-credential-req-agent-open'));
  expect(app.open).toHaveBeenCalledExactlyOnceWith('local', 'req-agent');
  act(() => requestEnded({ workerId: 'local', requestId: 'req-agent', outcome: 'closed' }));
  expect(rows()).toHaveLength(1);
  act(() => requestEnded({ workerId: 'local', requestId: 'req-agent', outcome: 'approved' }));
  expect(rows()).toEqual([]);
  expect(screen.getByRole('status')).toHaveTextContent('0');
});

it.each<[string, object, string[]]>([
  ['its session', { hasPending: true }, ['credential']],
  ['its side chat', { sideChatId: 'chat-1', sideChatWaiting: true }, ['credential']],
  ['another session', { hasPending: true, sideChatId: 'chat-1' }, ['session', 'credential']],
  ['its session with a waiting task', { hasPending: true, delegatedWaiting: true }, ['session', 'credential']],
])('lists a request once, beside whatever else waits: %s', (_, custom, kinds) => {
  const id = 'sideChatId' in custom ? 'parent' : 'chat-1';
  const session = { id, remoteId: id, title: 'Fix login', custom } as SessionItem;
  const items = needsYou({ sessions: [session], interactions: [], credentials: [agentRequest()] });
  expect(items.map(({ kind }) => kind)).toEqual(kinds);
});

it('says why a request cannot be opened', async () => {
  const app = await show([agentRequest()]);
  app.open.mockRejectedValue({ code: 'window_failed' });
  await act(async () => fireEvent.click(screen.getByTestId('needs-you-credential-req-agent-open')));
  expect(toast.error).toHaveBeenCalledExactlyOnceWith('This request can’t be opened', expect.anything());
});

it('shows on a project’s page only what is asked for that project', async () => {
  await show([agentRequest(), request()], { project: 'project-1' });
  expect(rows()).toEqual([expect.stringContaining('“Fix login” wants to use')]);
});

it('lists nothing in an app that cannot approve', async () => {
  await show([agentRequest()], { approval: false });
  expect(rows()).toEqual([]);
});

it('names the other Mac that approves a request, and opens its chat or the list of requests', async () => {
  const app = await show([agentRequest(), request()], { id: 'studio', refused: 'other_key' });
  expect(rows()).toEqual([
    expect.stringContaining('Approve this on Studio'),
    expect.stringContaining('Approve this on Studio'),
  ]);
  fireEvent.click(screen.getByTestId('needs-you-credential-req-agent-open'));
  expect(switchToThread).toHaveBeenCalledExactlyOnceWith('chat-1');
  fireEvent.click(screen.getByTestId('needs-you-credential-req-1-open'));
  expect(useSettingsStore.getState().activeTab).toBe('credentials');
  expect(app.open).not.toHaveBeenCalled();
});
