/** What a bot's turn reads of a shared project, on each kind of worker, and what a question to a bot takes along. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// First, so the modules below load with the mocks it sets.
import { app, bot, directory, fake } from './home-harness';
import type { DaemonTarget } from '@qlan-ro/mainframe-types';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { jamesMember, ownerProject } from '../../cloud-team/__tests__/fixtures';
import { writeGlobalMemory } from '../../my-work/my-work-storage';
import { useCloudAccount, type Account } from '../../cloud/account';
import { confirmWorkerBinding } from '../../sessions/run-on/worker-bindings';
import { useDirectory } from '../bot-listings';
import { addRemoteBot, usePlacement } from '../placement/placement-store';
import { memoryKey } from '../PrivateMemory';
import { getTurnContext, questionContext } from '../turn-context';

const MAC: DaemonTarget = { id: 'local', kind: 'local', label: 'This Mac', baseUrl: 'http://127.0.0.1:1', token: null };
const STUDIO: DaemonTarget = { ...MAC, id: 'studio', kind: 'remote', label: 'Studio', token: 't' };
const TEAM: DaemonTarget = { ...STUDIO, id: 'workspace:w1', label: 'Team server' };
const shared = { projectInstructions: 'Use titles', projectKnowledge: ['Blue'] };
const chat = { id: 'a', projectId: 'p', noProject: false, temporary: false };

let transport: ReturnType<typeof vi.fn>;

/** The project is shared, linked to Cloud as project `p` on `workerId`. */
function share(workerId: string) {
  const account = { profile: jamesMember, transport, signal: new AbortController().signal } as unknown as Account;
  useCloudAccount.setState({ account });
  fake.access.mockImplementation((id: string, on: string) =>
    id === 'p' && on === workerId ? { account, project: ownerProject } : null,
  );
}

function start(worker: DaemonTarget) {
  setActiveDaemon(worker);
  writeGlobalMemory(jamesMember.id, 'Metric');
  localStorage.setItem(memoryKey(jamesMember.id, chat.projectId), 'One paragraph');
}

beforeEach(() => {
  const rules = { instructions: 'Use titles', revision: 1, entries: [{ text: 'Blue' }] };
  transport = vi.fn().mockResolvedValue({ status: 200, body: { data: rules } });
});
afterEach(() => {
  cleanup();
  act(() => useCloudAccount.setState({ account: null }));
  localStorage.clear();
  useDirectory.setState({ entries: new Map() });
  usePlacement.setState({ remoteBots: {} });
  setActiveDaemon(MAC);
});

const memory = { globalMemory: 'Metric', projectMemory: 'One paragraph' };
it.each([
  ['this Mac', MAC, { ...shared, ...memory }],
  ['the person’s own server', STUDIO, { ...shared, ...memory }],
  ['a project worker, which never gets a memory', TEAM, shared],
])('sends the shared rules with a turn on %s', async (_, worker, expected) => {
  share(worker.id);
  start(worker);
  expect(await getTurnContext('a', chat)).toEqual(expected);
});

it('follows the shared project a server’s copy was chosen for, and says when its rules can’t be read', async () => {
  share('local');
  start(STUDIO);
  const copy = { ...chat, projectId: 'sp' };
  expect(await getTurnContext('a', copy)).toEqual({ globalMemory: 'Metric' });
  confirmWorkerBinding({ originWorkerId: 'local', originProjectId: 'p', workerId: 'studio' }, 'sp');
  expect(await getTurnContext('a', copy)).toEqual({ ...shared, globalMemory: 'Metric' });
  transport.mockRejectedValue(new Error('offline'));
  await expect(getTurnContext('a', copy)).rejects.toThrow('Couldn’t load the project instructions');
});

describe('a message in the answer of a bot without a project', () => {
  const loose = { projectId: 'mainframe-no-project', noProject: true };
  const answer = { ...chat, ...loose, askedByChatId: 'asker' };
  const asker = (reply: () => Response) => vi.stubGlobal('fetch', async () => reply());
  const found = (session: object) => () => Response.json({ success: true, data: { id: 'asker', ...session } });
  beforeEach(() => {
    share('local');
    start(MAC);
    localStorage.setItem('mf:local-knowledge:' + JSON.stringify([jamesMember.id, 'local', 'p']), '["Mine"]');
  });
  afterEach(() => vi.unstubAllGlobals());

  it('follows the shared project of the session that asked, with this person’s notes', async () => {
    asker(found({ projectId: 'p', noProject: false }));
    expect(await getTurnContext('a', answer)).toEqual({
      ...shared,
      projectKnowledge: ['Blue', 'Mine'],
      globalMemory: 'Metric',
    });
  });

  it.each([
    ['has no project either', found(loose)],
    ['is deleted', () => Response.json({ success: false, error: 'Chat not found' }, { status: 404 })],
  ])('follows no project when that session %s', async (_, reply) => {
    asker(reply);
    expect(await getTurnContext('a', answer)).toEqual({ globalMemory: 'Metric' });
  });

  it('is held back when that session can’t be read', async () => {
    asker(() => Response.json({ success: false, error: 'Busy' }, { status: 500 }));
    await expect(getTurnContext('a', answer)).rejects.toThrow('Couldn’t read the session that asked');
  });
});

it('takes a project’s rules and notes along with a question, and never a memory', async () => {
  share('local');
  start(MAC);
  localStorage.setItem('mf:local-knowledge:' + JSON.stringify([jamesMember.id, 'local', 'p']), '["Mine"]');
  const rules = await questionContext({ workerId: 'local', projectId: 'p' });
  expect(rules).toEqual({ ...shared, projectKnowledge: ['Blue', 'Mine'] });
  fake.access.mockReturnValue(null);
  expect(await questionContext({ workerId: 'local', projectId: 'other' })).toEqual({});
});

it('sends empty instructions while the team has none, so the worker’s own don’t apply', async () => {
  share('local');
  start(MAC);
  transport.mockResolvedValue({ status: 200, body: { data: { instructions: '', revision: 0, entries: [] } } });
  expect(await getTurnContext('a', chat)).toEqual({ projectInstructions: '', ...memory });
  expect(await questionContext({ workerId: 'local', projectId: 'p' })).toEqual({ projectInstructions: '' });
});

it('tells only the coordinator which private bots run on another worker', async () => {
  start(MAC);
  addRemoteBot(
    { workerId: 'local', projectId: 'p' },
    { workerId: 'local', projectId: 'p2', botId: 'r', name: 'Robin' },
  );
  const listed = (coordinator: boolean) =>
    useDirectory.setState({
      entries: new Map([
        ['p', { loading: false, data: { ...directory, bots: [{ ...bot, coordinator, chatId: 'a' }] } }],
      ]),
    });
  listed(true);
  const context = await getTurnContext('a', chat);
  expect(context?.remoteSpecialists).toMatchObject([{ name: 'Robin', workerName: 'This Mac' }]);
  listed(false);
  expect((await getTurnContext('a', chat))?.remoteSpecialists).toBeUndefined();
});

const proposal = { id: 'h1', botId: 'finch', name: 'Finch', question: 'Dates?', status: 'pending', chatId: null };
const started = () => ({ chatId: 'child' });
it.each([
  ['a question to a specialist', 'Ask Finch', fake.consult, started],
  [
    'an approved proposal',
    'Approve once',
    fake.decideHandoff,
    () => ({ ...proposal, status: 'approved', chatId: 'child' }),
  ],
])('starts %s with the current shared rules, and not without them', async (_, button, sent, answer) => {
  share('local');
  fake.handoffs.mockResolvedValue([proposal]);
  sent.mockResolvedValue(answer());
  transport.mockRejectedValueOnce(new Error('offline'));
  render(app());
  fireEvent.click(await screen.findByText(button));
  await waitFor(() => expect(transport).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByText(button)).toBeEnabled());
  expect(sent).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(button));
  await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
  expect(sent.mock.lastCall?.slice(-1)[0]).toMatchObject(shared);
});
