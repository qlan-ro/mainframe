/** The Bots tab against two workers: what it lists, and which worker each change reaches. */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { answerWorkerProject, useProjectQuestion } from '../../placement/choose-project';
import {
  addRemoteBot,
  coordinatorSlot,
  pinConversation,
  recordOpened,
  setCoordinatorWorker,
  setDefaultWorker,
  usePlacement,
} from '../../placement/placement-store';
import { useProjectSettings } from '../../project-settings-store';
import { atlas, finch, iris, listing } from './fixtures';
import { net, refuse, resetNet, showSettings, writes } from './worker-net';

vi.mock('@/lib/host', () => ({
  getHost: () => ({
    daemons: {
      list: async () => [{ id: 'studio', kind: 'remote', label: 'Studio', host: 'studio.example' }],
      getToken: async () => 'studio-token',
    },
  }),
}));
vi.mock('@/lib/session-nav', () => ({ openSessionById: () => true, openSessionOn: vi.fn() }));
vi.mock('../../../sessions/runtime/use-thread-items', () => ({ useThreadItems: () => [] }));

const origin = { workerId: 'local', projectId: 'p' };
const listFinch = () => addRemoteBot(origin, { workerId: 'studio', projectId: 'sp', botId: 'finch', name: 'Finch' });
const row = (id: string) => screen.findByTestId(`bot-row-${id}`);

beforeEach(resetNet);
afterEach(() => vi.unstubAllGlobals());

async function openMenu(id: string) {
  await userEvent.click(within(await row(id)).getByTestId(`bot-menu-${id}`));
}
async function showFinch() {
  listFinch();
  showSettings();
  await waitFor(async () => expect(await row('finch')).toHaveTextContent('Review designs.'));
  await openMenu('finch');
}
async function editFinch() {
  await showFinch();
  await userEvent.click(screen.getByTestId('bot-edit-open-finch'));
  return screen.findByLabelText('Instructions');
}

it('lists every other bot with its audience and worker, and opens a bot’s chat from its row', async () => {
  listFinch();
  showSettings();
  expect(await row('iris')).toHaveTextContent('IrisCheck the palette.Only you · This Mac');
  await waitFor(async () => expect(await row('finch')).toHaveTextContent('FinchReview designs.Only you · Studio'));

  fireEvent.click(screen.getByRole('button', { name: 'Iris' }));
  await waitFor(() =>
    expect(writes()).toMatchObject([{ worker: 'local', path: '/api/projects/p/bots/iris/conversation' }]),
  );
  expect(useProjectSettings.getState().projectId).toBeUndefined();
});

it('says why a bot on an offline worker can’t be changed, and keeps it in the list', async () => {
  net.offline = true;
  listFinch();
  showSettings();
  await waitFor(async () => expect(await row('finch')).toHaveTextContent('Only you · Studio · Offline'));
  await openMenu('finch');
  for (const name of [/Edit….*Studio is offline/, /Remove….*Studio is offline/])
    expect(screen.getByRole('menuitem', { name })).toHaveAttribute('aria-disabled', 'true');
});

it('saves an edit on the bot’s own worker over the values it read', async () => {
  const input = await editFinch();
  expect(input).toHaveValue('Review designs.');
  expect(screen.getByTestId('bot-edit-save')).toBeDisabled();
  expect(screen.getByTestId('bot-edit-worker')).toHaveTextContent('Runs onStudio');
  expect(screen.getByTestId('bot-edit-provider')).toHaveTextContent('ProviderClaude');
  fireEvent.change(input, { target: { value: 'Review copy.' } });
  const name = screen.getByLabelText('Name');
  fireEvent.change(name, { target: { value: ' ' } });
  expect(screen.getByTestId('bot-edit-save')).toBeDisabled();
  fireEvent.change(name, { target: { value: 'Wren ' } });
  fireEvent.click(screen.getByTestId('bot-edit-save'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(writes()).toEqual([
    {
      worker: 'studio',
      method: 'PUT',
      path: '/api/projects/sp/bots/finch',
      body: {
        previous: { name: 'Finch', instructions: 'Review designs.', skills: [], memory: '' },
        next: { name: 'Wren', instructions: 'Review copy.', skills: [], memory: '' },
      },
    },
  ]);
});

const stale = 'Finch changed since you opened it.';
it.each<[string, Response, string]>([
  ['the bot changed meanwhile', refuse(409, stale), stale],
  ['the worker is too old to edit bots', refuse(404), 'Update Mainframe on Studio to make this change.'],
])('keeps the edit open with the reason when %s', async (_, answer, reason) => {
  net.answer = ({ method }) => (method === 'PUT' ? answer : undefined);
  fireEvent.change(await editFinch(), { target: { value: 'Review copy.' } });
  fireEvent.click(screen.getByTestId('bot-edit-save'));
  expect(await screen.findByRole('alert')).toHaveTextContent(reason);
  expect(screen.getByLabelText('Instructions')).toHaveValue('Review copy.');
  fireEvent.click(screen.getByTestId('bot-edit-reload'));
  expect(await screen.findByLabelText('Instructions')).toHaveValue('Review designs.');
});

async function moveIris() {
  showSettings();
  await openMenu('iris');
  await userEvent.click(screen.getByTestId('bot-edit-open-iris'));
  const dialog = within(await screen.findByTestId('bot-edit-iris'));
  await userEvent.click(await dialog.findByRole('combobox', { name: 'Runs on' }));
  await userEvent.click(await screen.findByRole('option', { name: 'Studio' }));
  fireEvent.click(screen.getByTestId('bot-edit-save'));
}

it('moves a bot with no conversation by creating it on the other worker, then removing it here', async () => {
  net.answer = ({ method, path }) =>
    method === 'POST' && path.endsWith('/bots')
      ? Response.json({ success: true, data: { ...iris, id: 'iris-2' } })
      : undefined;
  await moveIris();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(writes().map((r) => [r.worker, r.method, r.path])).toEqual([
    ['studio', 'POST', '/api/projects/sp/bots'],
    ['local', 'DELETE', '/api/projects/p/bots/iris'],
  ]);
  expect(writes()[0]!.body).toMatchObject({ name: 'Iris', instructions: 'Check the palette.', model: 'opus' });
  expect(Object.values(usePlacement.getState().remoteBots).flat()).toMatchObject([{ botId: 'iris-2', name: 'Iris' }]);
});

it('says that both copies exist when the first one couldn’t be removed after a move', async () => {
  net.answer = ({ method, path }) => {
    if (method === 'DELETE') return refuse(500, 'Disk is full.');
    return method === 'POST' && path.endsWith('/bots')
      ? Response.json({ success: true, data: { ...iris, id: 'iris-2' } })
      : undefined;
  };
  await moveIris();
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Iris is now on Studio, but the first copy is still on This Mac. Disk is full.',
  );
});

it('removes a bot on its own worker and stops listing it, or keeps it with the reason', async () => {
  net.answer = ({ method }) => (method === 'DELETE' ? refuse(500, 'Finch is still working.') : undefined);
  await showFinch();
  await userEvent.click(screen.getByTestId('bot-remove-finch'));
  fireEvent.click(await screen.findByTestId('bot-remove-confirm'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Finch is still working.');

  net.answer = () => undefined;
  fireEvent.click(screen.getByTestId('bot-remove-confirm'));
  await waitFor(() => expect(screen.queryByTestId('bot-row-finch')).toBeNull());
  expect(writes().slice(-1)[0]).toMatchObject({
    worker: 'studio',
    method: 'DELETE',
    path: '/api/projects/sp/bots/finch',
  });
});

it('gives the focus back to the control that opened a dialog, or to the tab once its row is gone', async () => {
  showSettings();
  const edit = await screen.findByTestId('my-instructions-edit');
  edit.focus();
  await userEvent.keyboard('{Enter}');
  expect(await screen.findByRole('textbox', { name: 'My instructions' })).toHaveFocus();
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(edit).toHaveFocus());

  await openMenu('iris');
  await userEvent.click(screen.getByTestId('bot-remove-iris'));
  fireEvent.click(await screen.findByTestId('bot-remove-cancel'));
  await waitFor(() => expect(screen.getByTestId('bot-menu-iris')).toHaveFocus());

  net.answer = ({ method }) => {
    if (method === 'DELETE') net.bots.local = listing(atlas);
    return undefined;
  };
  await openMenu('iris');
  await userEvent.click(screen.getByTestId('bot-remove-iris'));
  fireEvent.click(await screen.findByTestId('bot-remove-confirm'));
  await waitFor(() => expect(screen.queryByTestId('bot-row-iris')).toBeNull());
  expect(document.body).not.toHaveFocus();
});

it('changes how the coordinator hands out work, and goes back when the worker refuses', async () => {
  net.answer = ({ path }) => (path.endsWith('/delegation') ? refuse(404) : undefined);
  showSettings();
  fireEvent.click(await screen.findByRole('radio', { name: 'Manual' }));
  expect(await screen.findByText('Update Mainframe on This Mac to make this change.')).toBeVisible();
  expect(screen.getByRole('radio', { name: 'Ask first' })).toBeChecked();

  net.answer = ({ path }) => {
    if (path.endsWith('/delegation')) net.bots.local = listing({ ...atlas, delegation: 'manual' }, iris);
    return undefined;
  };
  fireEvent.click(screen.getByRole('radio', { name: 'Manual' }));
  await waitFor(() => expect(screen.getByRole('radio', { name: 'Manual' })).toBeChecked());
  expect(screen.getByTestId('delegation')).toHaveTextContent('Atlas never suggests work');
  expect(writes().slice(-1)[0]?.body).toEqual({ previous: 'ask', next: 'manual' });
});

it('lets the person place a coordinator with no conversation, and locks it once it has a message', async () => {
  setDefaultWorker('studio');
  const view = showSettings();
  expect(await screen.findByRole('combobox', { name: 'Runs on' })).toBeEnabled();
  expect(await row('atlas')).toHaveTextContent('Studio');
  view.unmount();

  net.started = true;
  showSettings();
  expect(await screen.findByText('Your chat started there and stays there.')).toBeVisible();
  expect(screen.getByTestId('placement-coordinator-row')).toHaveTextContent('This Mac');
  expect(screen.queryByRole('combobox', { name: 'Runs on' })).toBeNull();
  expect(await row('atlas')).toHaveTextContent('This Mac');
});

const STUDIO = {
  id: 'studio',
  kind: 'remote',
  label: 'Studio',
  baseUrl: 'https://studio.example',
  token: 't',
} as const;

it.each<[string, () => void]>([
  [
    'stays on',
    () => pinConversation(coordinatorSlot(origin), { workerId: 'studio', projectId: 'sp', chatId: 'there' }),
  ],
  ['would start on', () => setCoordinatorWorker(origin, 'studio')],
])('leads to the worker a coordinator %s instead of saving settings it never reads', async (_, place) => {
  place();
  showSettings();
  expect(await screen.findByTestId('coordinator-elsewhere')).toHaveTextContent(
    'Atlas runs on Studio and reads these there. Switch to Studio to change them.',
  );
  expect(screen.queryByTestId('my-instructions-edit')).toBeNull();
  expect(screen.queryByTestId('delegation')).toBeNull();
  fireEvent.click(screen.getByTestId('project-memory-edit'));
  expect(await screen.findByRole('dialog')).toHaveTextContent('this project’s chats on This Mac');
  fireEvent.click(screen.getByTestId('project-memory-cancel'));
});

it('takes the settings of a coordinator that a project elsewhere placed on this worker', async () => {
  recordOpened(coordinatorSlot({ workerId: 'local', projectId: 'mac' }), {
    workerId: 'studio',
    projectId: 'p',
    chatId: 'home',
  });
  net.bots.studio = listing(atlas, iris);
  act(() => setActiveDaemon(STUDIO));
  showSettings();
  expect(await screen.findByTestId('my-instructions-edit')).toBeVisible();
  fireEvent.click(screen.getByRole('radio', { name: 'Manual' }));
  await waitFor(() => expect(writes()).toMatchObject([{ worker: 'studio', path: '/api/projects/p/bots/delegation' }]));
});

it('offers no memory on a project worker, which never gets it', async () => {
  net.bots.studio = listing(atlas);
  act(() => setActiveDaemon({ ...STUDIO, id: 'workspace:w1' }));
  showSettings();
  expect(await screen.findByTestId('project-memory-off')).toHaveTextContent('Never sent to a project worker.');
  expect(screen.queryByTestId('project-memory-edit')).toBeNull();
});

it('replaces the coordinator and opens a new conversation with it', async () => {
  pinConversation(coordinatorSlot(origin), { ...origin, chatId: 'home' });
  net.answer = ({ path }) => {
    if (path.endsWith('/coordinator'))
      net.bots.local = listing({ ...atlas, id: 'ada', name: 'Ada', chatId: null }, iris);
    return undefined;
  };
  showSettings();
  await openMenu('atlas');
  await userEvent.click(screen.getByTestId('coordinator-replace-open'));
  fireEvent.change(await screen.findByLabelText('Name'), { target: { value: ' Ada ' } });
  fireEvent.click(screen.getByTestId('coordinator-replace-confirm'));
  await waitFor(() =>
    expect(writes().map((r) => r.path)).toEqual([
      '/api/projects/p/bots/coordinator',
      '/api/projects/p/bots/ada/conversation',
    ]),
  );
  expect(writes()[0]!.body).toEqual({ previousId: 'atlas', name: 'Ada', adapterId: 'claude' });
});

it('offers to hand out work only once there is a bot to hand it to', async () => {
  net.bots.local = listing(atlas);
  showSettings();
  expect(await screen.findByTestId('project-bots-empty')).toHaveTextContent('No other bots yet.');
  expect(screen.queryByTestId('delegation')).toBeNull();
});

it('brings the coordinator’s settings into focus from outside the page', async () => {
  useProjectSettings.setState({ tab: 'members' });
  showSettings();
  act(() => useProjectSettings.getState().openCoordinator('p'));
  expect(await screen.findByTestId('my-instructions-edit')).toHaveFocus();
});

it('on a Home elsewhere, asks which This Mac project to link before listing its bots', async () => {
  net.bots.studio = listing(atlas, finch);
  act(() => setActiveDaemon(STUDIO));
  showSettings();
  fireEvent.click(await screen.findByRole('button', { name: 'Link a project…' }));
  expect(useProjectQuestion.getState().pending).toMatchObject({
    workerId: 'local',
    origin: { workerId: 'studio', projectId: 'p' },
  });
  act(() => answerWorkerProject(undefined));
  fireEvent.click(screen.getByRole('button', { name: 'Link a project…' }));
  await act(async () => answerWorkerProject('mac'));
  expect(screen.getByRole('button', { name: 'Change project…' })).toBeVisible();
});
