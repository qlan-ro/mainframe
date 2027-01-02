/** The coordinator's part of the Bots tab: what it reads, where it runs and who replaces it. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import {
  coordinatorSlot,
  pinConversation,
  recordOpened,
  setCoordinatorWorker,
  setDefaultWorker,
} from '../../placement/placement-store';
import { coordinator, iris, listing } from './fixtures';
import { net, refuse, resetNet, showSettings, writes } from './worker-net';

vi.mock('@/lib/host', () => ({
  getHost: () => ({
    daemons: {
      list: async () => [{ id: 'studio', kind: 'remote', label: 'Studio', host: 'studio.example' }],
      getToken: async () => 'studio-token',
    },
  }),
}));
vi.mock('@/lib/session-nav', () => ({ openSessionById: () => true, openSessionOn: vi.fn(async () => true) }));
vi.mock('../../../sessions/runtime/use-thread-items', () => ({ useThreadItems: () => [] }));

const origin = { workerId: 'local', projectId: 'p' };
const STUDIO = {
  id: 'studio',
  kind: 'remote',
  label: 'Studio',
  baseUrl: 'https://studio.example',
  token: 't',
} as const;

beforeEach(resetNet);
afterEach(() => vi.unstubAllGlobals());

async function pickManual() {
  const menu = await screen.findByRole('combobox', { name: 'Handing work to other bots' });
  fireEvent.keyDown(menu, { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: /^Manual/ }));
}

it('changes how the coordinator hands out work, and goes back when the worker refuses', async () => {
  net.answer = ({ path }) => (path.endsWith('/delegation') ? refuse(404) : undefined);
  showSettings();
  fireEvent.click(await screen.findByTestId('bot-row-coordinator-open'));
  await pickManual();
  expect(await screen.findByText(/Update Mainframe on this Mac to make this change/)).toBeVisible();
  expect(screen.getByRole('combobox', { name: 'Handing work to other bots' })).toHaveTextContent('Ask first');

  net.answer = ({ path }) => {
    if (path.endsWith('/delegation')) net.bots.local = listing({ ...coordinator, delegation: 'manual' }, iris);
    return undefined;
  };
  await pickManual();
  await waitFor(() =>
    expect(screen.getByRole('combobox', { name: 'Handing work to other bots' })).toHaveTextContent('Manual'),
  );
  expect(screen.getByTestId('delegation')).toHaveTextContent('Coordinator never suggests work');
  expect(writes().slice(-1)[0]?.body).toEqual({ previous: 'ask', next: 'manual' });
});

it('lets the person place a coordinator with no conversation, and locks it once it has a message', async () => {
  setDefaultWorker('studio');
  const view = showSettings();
  fireEvent.click(await screen.findByTestId('bot-row-coordinator-open'));
  const picker = await screen.findByRole('combobox', { name: 'Runs on' });
  expect(picker).toBeEnabled();
  expect(picker).toHaveTextContent('Studio');
  view.unmount();

  net.started = true;
  showSettings();
  fireEvent.click(await screen.findByTestId('bot-row-coordinator-open'));
  expect(await screen.findByText('Your chat started there and stays there.')).toBeVisible();
  expect(screen.getByTestId('placement-coordinator-row')).toHaveTextContent('This Mac');
  expect(screen.queryByRole('combobox', { name: 'Runs on' })).toBeNull();
});

it.each<[string, () => void]>([
  [
    'stays on',
    () => pinConversation(coordinatorSlot(origin), { workerId: 'studio', projectId: 'sp', chatId: 'there' }),
  ],
  ['would start on', () => setCoordinatorWorker(origin, 'studio')],
])('leads to the worker a coordinator %s instead of saving settings it never reads', async (_, place) => {
  place();
  showSettings();
  fireEvent.click(await screen.findByTestId('bot-row-coordinator-open'));
  expect(await screen.findByTestId('coordinator-elsewhere')).toHaveTextContent(
    'Coordinator runs on Studio and reads these there. Switch to Studio to change them.',
  );
  expect(screen.queryByTestId('my-instructions-edit')).toBeNull();
  expect(screen.queryByTestId('delegation')).toBeNull();
  fireEvent.click(screen.getByTestId('project-memory-edit'));
  expect(await screen.findByRole('dialog')).toHaveTextContent('this project’s chats on this Mac');
  fireEvent.click(screen.getByTestId('project-memory-cancel'));
});

it('takes the settings of a coordinator that a project elsewhere placed on this worker', async () => {
  recordOpened(coordinatorSlot({ workerId: 'local', projectId: 'mac' }), {
    workerId: 'studio',
    projectId: 'p',
    chatId: 'home',
  });
  net.bots.studio = listing(coordinator, iris);
  act(() => setActiveDaemon(STUDIO));
  showSettings();
  fireEvent.click(await screen.findByTestId('bot-row-coordinator-open'));
  expect(await screen.findByTestId('my-instructions-edit')).toBeVisible();
  await pickManual();
  await waitFor(() => expect(writes()).toMatchObject([{ worker: 'studio', path: '/api/projects/p/bots/delegation' }]));
});

it('offers no memory on a project worker, which never gets it', async () => {
  net.bots.studio = listing(coordinator);
  act(() => setActiveDaemon({ ...STUDIO, id: 'workspace:w1' }));
  showSettings();
  fireEvent.click(await screen.findByTestId('bot-row-coordinator-open'));
  expect(await screen.findByTestId('project-memory-off')).toHaveTextContent('Never sent to a project worker.');
  expect(screen.queryByTestId('project-memory-edit')).toBeNull();
});

it('replaces the coordinator and opens a new conversation with it', async () => {
  pinConversation(coordinatorSlot(origin), { ...origin, chatId: 'home' });
  net.answer = ({ path }) => {
    if (path.endsWith('/coordinator'))
      net.bots.local = listing({ ...coordinator, id: 'ada', name: 'Ada', chatId: null }, iris);
    return undefined;
  };
  showSettings();
  fireEvent.click(await screen.findByTestId('bot-row-coordinator-open'));
  await userEvent.click(await screen.findByTestId('bot-menu-coordinator'));
  await userEvent.click(screen.getByTestId('coordinator-replace-open'));
  fireEvent.change(await screen.findByLabelText('Name'), { target: { value: ' Ada ' } });
  fireEvent.click(screen.getByTestId('coordinator-replace-confirm'));
  await waitFor(() =>
    expect(writes().map((r) => r.path)).toEqual([
      '/api/projects/p/bots/coordinator',
      '/api/projects/p/bots/ada/conversation',
    ]),
  );
  expect(writes()[0]!.body).toEqual({ previousId: 'coordinator', name: 'Ada', adapterId: 'claude' });
});

it('offers to hand out work only once there is a bot to hand it to', async () => {
  net.bots.local = listing(coordinator);
  showSettings();
  expect(await screen.findByTestId('project-bots-empty')).toHaveTextContent('No other bots yet.');
  expect(screen.queryByTestId('delegation')).toBeNull();
});

it('asks before overwriting private instructions saved elsewhere', async () => {
  net.answer = ({ path, body }) => {
    if (!path.endsWith('/instructions')) return;
    if (net.bots.local.revision === 1) {
      net.bots.local = { ...net.bots.local, revision: 2, myInstructions: 'List the risks first.' };
      return refuse(409, 'Instructions changed.');
    }
    net.bots.local = { ...net.bots.local, ...(body as object), revision: 3 };
    return Response.json({ success: true, data: net.bots.local });
  };
  showSettings();
  fireEvent.click(await screen.findByTestId('bot-row-coordinator-open'));
  fireEvent.click(await screen.findByTestId('my-instructions-edit'));
  const input = await screen.findByTestId('my-instructions-input');
  fireEvent.change(input, { target: { value: 'Start with the plan.' } });
  fireEvent.click(screen.getByTestId('my-instructions-save'));
  await screen.findByText('List the risks first.', { selector: 'span' });
  expect(screen.getByRole('dialog')).toHaveTextContent('List the risks first.');
  expect(input).toHaveValue('Start with the plan.');
  expect(screen.queryByTestId('my-instructions-save')).toBeNull();
  fireEvent.click(screen.getByText('Keep editing mine'));
  fireEvent.click(screen.getByTestId('my-instructions-save'));
  await waitFor(() => expect(net.bots.local.myInstructions).toBe('Start with the plan.'));
});

it('does not pin a started chat that the coordinator no longer owns', async () => {
  net.started = true;
  net.answer = ({ path }) => {
    if (path === '/api/chats/home') net.bots.local = listing({ ...coordinator, id: 'ada', chatId: null });
    return undefined;
  };
  showSettings();
  fireEvent.click(await screen.findByTestId('bot-row-coordinator-open'));
  await waitFor(() => expect(net.sent.some(({ path }) => path === '/api/chats/home')).toBe(true));
  await act(async () => undefined);
  expect(screen.getByRole('combobox', { name: 'Runs on' })).toBeEnabled();
});

it('lets me keep editing after the worker saved my instructions but lost the reply', async () => {
  net.answer = ({ path, body }) => {
    if (!path.endsWith('/instructions')) return;
    const { revision, myInstructions } = body as { revision: number; myInstructions: string };
    if (revision !== net.bots.local.revision) return refuse(409, 'Instructions changed.');
    net.bots.local = { ...net.bots.local, revision: revision + 1, myInstructions };
    if (revision === 1) return refuse(502, 'Lost reply.');
    return Response.json({ success: true, data: net.bots.local });
  };
  showSettings();
  fireEvent.click(await screen.findByTestId('bot-row-coordinator-open'));
  fireEvent.click(await screen.findByTestId('my-instructions-edit'));
  const input = await screen.findByTestId('my-instructions-input');
  fireEvent.change(input, { target: { value: 'Plan first.' } });
  fireEvent.click(screen.getByTestId('my-instructions-save'));
  await screen.findByText('Plan first.', { selector: 'span' });
  await waitFor(() => expect(input).toBeEnabled());
  const error = screen.queryByText('Lost reply.');
  fireEvent.change(input, { target: { value: 'Plan first. Then test.' } });
  expect(screen.queryByText('Keep editing mine')).toBeNull();
  expect(error).toBeNull();
  fireEvent.click(screen.getByTestId('my-instructions-save'));
  await waitFor(() => expect(screen.queryByTestId('my-instructions-input')).toBeNull());
  expect(net.bots.local.myInstructions).toBe('Plan first. Then test.');
});
