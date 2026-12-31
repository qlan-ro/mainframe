/** The Bots tab against two workers: what it lists, and which worker each change reaches. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Toaster } from '@/components/ui/sonner';
import { toast } from 'sonner';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { answerWorkerProject, useProjectQuestion } from '../../placement/choose-project';
import { addRemoteBot, usePlacement } from '../../placement/placement-store';
import { useProjectSettings } from '../../project-settings-store';
import { coordinator, finch, iris, listing } from './fixtures';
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
const listFinch = () => addRemoteBot(origin, { workerId: 'studio', projectId: 'sp', botId: 'finch', name: 'Finch' });
const row = (id: string) => screen.findByTestId(`bot-row-${id}`);

const STUDIO = {
  id: 'studio',
  kind: 'remote',
  label: 'Studio',
  baseUrl: 'https://studio.example',
  token: 't',
} as const;

beforeEach(resetNet);
afterEach(() => vi.unstubAllGlobals());

async function openMenu(id: string) {
  if (!screen.queryByTestId(`bot-menu-${id}`)) await userEvent.click(await screen.findByTestId(`bot-row-${id}-open`));
  await userEvent.click(await screen.findByTestId(`bot-menu-${id}`));
}
async function showFinch() {
  listFinch();
  showSettings();
  await waitFor(async () => expect(await row('finch')).toHaveTextContent('Review designs.'));
  await openMenu('finch');
}
async function editFinch() {
  listFinch();
  showSettings();
  await userEvent.click(await screen.findByTestId('bot-row-finch-open'));
  return screen.findByLabelText('Instructions');
}

it('groups private bots and opens a chat from the settings page', async () => {
  listFinch();
  showSettings();
  expect(await row('iris')).toHaveTextContent('IrisCheck the palette.');
  await waitFor(async () => expect(await row('finch')).toHaveTextContent('FinchReview designs.On Studio'));
  const faces = await Promise.all(['coordinator', 'iris', 'finch'].map(row));
  expect(faces.map((shown) => shown.querySelector('img')?.dataset.face)).toEqual(['pip', 'milo', 'dash']);
  // The @ list reads it from here, also while Studio is offline.
  expect(Object.values(usePlacement.getState().remoteBots).flat()).toMatchObject([{ botId: 'finch', face: 'dash' }]);

  expect(screen.getByText('Your bots')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Iris' }));
  expect(await screen.findByLabelText('Instructions')).toHaveValue('Check the palette.');
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByTestId('bot-open-chat'));
  await waitFor(() =>
    expect(writes()).toMatchObject([{ worker: 'local', path: '/api/projects/p/bots/iris/conversation' }]),
  );
  expect(useProjectSettings.getState().projectId).toBeUndefined();
});

it('says why a bot on an offline worker can’t be changed, and keeps it in the list', async () => {
  net.offline = true;
  listFinch();
  showSettings();
  await waitFor(async () => expect(await row('finch')).toHaveTextContent('Studio · Offline'));
  await openMenu('finch');
  expect(screen.getByRole('menuitem', { name: 'Remove…' })).toHaveAttribute('aria-disabled', 'true');
});

it('saves an edit on the bot’s own worker over the values it read, with the memory it doesn’t show', async () => {
  const input = await editFinch();
  expect(input).toHaveValue('Review designs.');
  expect(screen.queryByDisplayValue('Skips icons.')).toBeNull();
  expect(screen.getByTestId('bot-edit-save')).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByTestId('bot-edit-worker')).toHaveTextContent('Runs onStudio');
  expect(screen.getByTestId('bot-edit-provider')).toHaveTextContent('ProviderClaude');
  fireEvent.change(input, { target: { value: 'Review copy.' } });
  const name = screen.getByLabelText('Name');
  fireEvent.change(name, { target: { value: ' ' } });
  expect(screen.getByTestId('bot-edit-save')).toHaveAccessibleDescription('The bot needs a name');
  fireEvent.change(name, { target: { value: 'Wren ' } });
  fireEvent.click(screen.getByTestId('bot-edit-save'));
  await waitFor(() => expect(screen.queryByTestId('bot-edit-save')).toBeNull());
  expect(writes()).toEqual([
    {
      worker: 'studio',
      method: 'PUT',
      path: '/api/projects/sp/bots/finch',
      body: {
        previous: { name: 'Finch', instructions: 'Review designs.', skills: [], memory: 'Skips icons.' },
        next: { name: 'Wren', instructions: 'Review copy.', skills: [], memory: 'Skips icons.' },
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
  toast.dismiss();
  expect(await screen.findByLabelText('Instructions')).toHaveValue('Review designs.');
});

it('closes a changed bot at once, and Reopen shows its page as it was', async () => {
  render(<Toaster />);
  fireEvent.change(await editFinch(), { target: { value: 'Review type.' } });
  fireEvent.click(screen.getByTestId('bot-edit-cancel'));
  expect(screen.queryByTestId('bot-edit-finch')).toBeNull();
  expect(await screen.findByText('Your changes to Finch weren’t saved')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Reopen' }));
  expect(await screen.findByLabelText('Instructions')).toHaveValue('Review type.');
});

async function openIris() {
  showSettings();
  await userEvent.click(await screen.findByTestId('bot-row-iris-open'));
  await screen.findByLabelText('Instructions');
}
async function moveToStudio() {
  await userEvent.click(await screen.findByRole('combobox', { name: 'Runs on' }));
  await userEvent.click(await screen.findByRole('option', { name: 'Studio' }));
  fireEvent.click(screen.getByTestId('bot-edit-save'));
}

it('moves a bot with no conversation with the face picked since its settings opened, then removes it here', async () => {
  net.answer = ({ method, path, body }) => {
    if (path.endsWith('/iris/face')) {
      net.bots.local = listing(coordinator, { ...iris, ...(body as Pick<typeof iris, 'face'>) });
      return Response.json({ success: true, data: net.bots.local.bots[1] });
    }
    if (method !== 'POST' || !path.endsWith('/bots')) return;
    const made = { ...iris, ...(body as object), id: 'iris-2', projectId: 'sp' };
    net.bots.studio = listing(made);
    return Response.json({ success: true, data: made });
  };
  await openIris();
  fireEvent.change(screen.getByLabelText('Instructions'), { target: { value: 'Check the type.' } });
  await userEvent.click(screen.getByRole('button', { name: 'Change the face of Iris' }));
  await userEvent.click(await screen.findByRole('radio', { name: 'Red face' }));
  await userEvent.keyboard('{Escape}');
  await moveToStudio();
  await waitFor(() => expect(screen.queryByTestId('bot-edit-save')).toBeNull());
  expect(writes().map((r) => [r.worker, r.method, r.path])).toEqual([
    ['local', 'PUT', '/api/projects/p/bots/iris/face'],
    ['studio', 'POST', '/api/projects/sp/bots'],
    ['local', 'DELETE', '/api/projects/p/bots/iris'],
  ]);
  expect(writes()[1]!.body).toMatchObject({
    name: 'Iris',
    face: 'nova',
    instructions: 'Check the type.',
    model: 'opus',
  });
  expect(Object.values(usePlacement.getState().remoteBots).flat()).toMatchObject([
    { botId: 'iris-2', name: 'Iris', face: 'nova' },
  ]);
  await waitFor(async () => expect(await row('iris-2')).toHaveTextContent('IrisCheck the type.On Studio'));
});

it('says that both copies exist when the first one couldn’t be removed after a move', async () => {
  net.answer = ({ method, path }) => {
    if (method === 'DELETE') return refuse(500, 'Disk is full.');
    return method === 'POST' && path.endsWith('/bots')
      ? Response.json({ success: true, data: { ...iris, id: 'iris-2' } })
      : undefined;
  };
  await openIris();
  await moveToStudio();
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Iris is now on Studio, but the first copy is still on this Mac. Disk is full.',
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
  await screen.findByTestId('bot-row-coordinator');
  await waitFor(() => expect(screen.queryByTestId('bot-row-finch')).toBeNull());
  expect(writes().slice(-1)[0]).toMatchObject({
    worker: 'studio',
    method: 'DELETE',
    path: '/api/projects/sp/bots/finch',
  });
});

it('gives the focus back to the control that opened a dialog, or to the tab once its row is gone', async () => {
  showSettings();
  fireEvent.click(await screen.findByTestId('bot-row-coordinator-open'));
  const edit = await screen.findByTestId('my-instructions-edit');
  edit.focus();
  await userEvent.keyboard('{Enter}');
  expect(await screen.findByRole('textbox', { name: 'My instructions' })).toHaveFocus();
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(edit).toHaveFocus());
  fireEvent.click(screen.getByTestId('bots-back'));

  await openMenu('iris');
  await userEvent.click(screen.getByTestId('bot-remove-iris'));
  fireEvent.click(await screen.findByTestId('bot-remove-cancel'));
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(screen.getByTestId('bot-menu-iris')).toHaveFocus());

  net.answer = ({ method }) => {
    if (method === 'DELETE') net.bots.local = listing(coordinator);
    return undefined;
  };
  await openMenu('iris');
  await userEvent.click(screen.getByTestId('bot-remove-iris'));
  fireEvent.click(await screen.findByTestId('bot-remove-confirm'));
  await screen.findByTestId('bot-row-coordinator');
  await waitFor(() => expect(screen.getByTestId('project-settings-bots')).toHaveFocus());
  expect(screen.queryByTestId('bot-row-iris')).toBeNull();
});

it('on a Home elsewhere, asks which This Mac project to link before listing its bots', async () => {
  net.bots.studio = listing(coordinator, finch);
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

it('does not send typing back to the tabs after leaving a bot', async () => {
  showSettings();
  await userEvent.click(await screen.findByTestId('bot-row-iris-open'));
  await screen.findByLabelText('Instructions');
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
  fireEvent.click(screen.getByTestId('bots-back'));
  act(() => useProjectSettings.getState().open('p', 'general'));
  const input = await screen.findByLabelText('New note');
  input.focus();
  act(() => frames.forEach((frame) => frame(0)));
  await userEvent.keyboard('Keep this');
  expect(input).toHaveValue('Keep this');
  fireEvent.change(input, { target: { value: '' } });
});
