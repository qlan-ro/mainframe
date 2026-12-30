/** Project settings of a shared project: what the owner, a member and someone Cloud can't answer may do. */
import { render, act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useCloudAccount } from '../../../cloud/account';
import { refreshCloud } from '../../../cloud/workspace';
import { useConfirmBridge } from '@/lib/confirm-bridge';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { confirmWorkerBinding } from '../../../sessions/run-on/worker-bindings';
import { useProjectSettings } from '../../project-settings-store';
import { cloud, signIn, signOut } from './cloud-net';
import { net, refuse, resetNet, showSettings, writes } from './worker-net';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';

beforeEach(() => void render(<ConfirmDialogHost />));

vi.mock('@/features/cloud/account', async (original) => ({
  ...(await original<typeof import('@/features/cloud/account')>()),
  cloudConfigured: () => true,
}));

vi.mock('@/lib/host', () => ({ getHost: () => ({ daemons: { list: async () => [], getToken: async () => null } }) }));
vi.mock('@/lib/session-nav', () => ({ openSessionById: () => true, openSessionOn: vi.fn(async () => true) }));
vi.mock('@/lib/api/projects', () => ({ getProjectFolders: async () => [] }));
vi.mock('../../../sessions/runtime/use-thread-items', () => ({ useThreadItems: () => [] }));

beforeEach(resetNet);
afterEach(() => {
  act(signOut);
  vi.unstubAllGlobals();
});

async function openMenu(id: string) {
  await userEvent.click(await screen.findByTestId(`bot-row-${id}-open`));
  await userEvent.click(await screen.findByTestId(`bot-menu-${id}`));
}

it('gives a member the details of a shared bot, and no way to edit it or replace the coordinator', async () => {
  await signIn('member');
  showSettings();
  const shared = await screen.findByTestId('bot-row-shared');
  await waitFor(() => expect(shared).toHaveTextContent('DesignerEveryone · Build server'));
  await userEvent.click(within(shared).getByTestId('bot-row-shared-open'));
  const about = await screen.findByTestId('shared-bot-settings-shared');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByTestId('bot-menu-shared')).toBeNull();
  expect(about).toHaveTextContent('ProviderClaude · Opus 4.8');
  expect(about).toHaveTextContent('Created byJames');
  expect(within(about).queryByRole('textbox')).toBeNull();
  fireEvent.click(screen.getByTestId('bots-back'));

  await openMenu('atlas');
  const replace = screen.getByRole('menuitem', { name: 'Replace…' });
  expect(replace).toHaveAttribute('aria-disabled', 'true');
  expect(replace).toHaveAccessibleDescription(/Only the project owner/);
});

it('lets only the owner edit the instructions everyone reads', async () => {
  await signIn('member');
  useProjectSettings.setState({ tab: 'general' });
  const view = showSettings();
  expect(await screen.findByText('Use titles.')).toBeVisible();
  expect(screen.queryByLabelText('Project name')).toBeNull();
  expect(screen.getByTestId('project-instructions')).toHaveTextContent('Only the project owner can change these.');
  expect(screen.queryByRole('textbox', { name: 'Project instructions' })).toBeNull();
  view.unmount();

  await act(() => signIn('owner'));
  showSettings();
  expect(await screen.findByLabelText('Project name')).toBeEnabled();
  fireEvent.click(await screen.findByTestId('project-instructions-open'));
  expect(await screen.findByRole('textbox', { name: 'Project instructions' })).toHaveValue('Use titles.');
});

it('says that a server’s matched copy follows the shared instructions, not the ones stored there', async () => {
  await signIn('owner');
  useProjectSettings.setState({ projectId: 'p', tab: 'general' });
  setActiveDaemon({ id: 'studio', kind: 'remote', label: 'Studio', baseUrl: 'https://studio.example', token: 't' });
  showSettings();
  fireEvent.click(await screen.findByTestId('project-instructions-open'));
  expect(await screen.findByRole('textbox', { name: 'Project instructions' })).toHaveValue('Write in British English.');

  act(() => confirmWorkerBinding({ originWorkerId: 'local', originProjectId: 'p', workerId: 'studio' }, 'p'));
  expect(await screen.findByText('Bots here follow the shared project’s instructions.')).toBeVisible();
  expect(screen.queryByRole('textbox', { name: 'Project instructions' })).toBeNull();
  expect(screen.getByTestId('project-knowledge')).toHaveTextContent('Bots here read the shared project’s notes.');
  expect(screen.getByTestId('project-knowledge')).not.toHaveTextContent('Kept on this Mac');
  act(signOut);
  fireEvent.click(await screen.findByTestId('project-instructions-open'));
  expect(await screen.findByRole('textbox', { name: 'Project instructions' })).toHaveValue('Write in British English.');
});

it('shows the shared project’s team and workers on a server’s matched copy, and never shares that copy again', async () => {
  await signIn('owner');
  useProjectSettings.setState({ projectId: 'p', tab: 'members' });
  setActiveDaemon({ id: 'studio', kind: 'remote', label: 'Studio', baseUrl: 'https://studio.example', token: 't' });
  confirmWorkerBinding({ originWorkerId: 'local', originProjectId: 'p', workerId: 'studio' }, 'p');
  showSettings();
  expect(await screen.findByTestId('cloud-team-member-mem-olivia')).toBeVisible();

  await userEvent.click(screen.getByTestId('project-settings-workers'));
  expect(await screen.findByTestId('project-workers-row-w', {}, { timeout: 5_000 })).toBeVisible();

  await userEvent.click(screen.getByTestId('project-settings-members'));
  expect(await screen.findByTestId('cloud-team-invite-open')).toHaveTextContent('Create invitation link');

  act(signOut);
  expect(await screen.findByText(/Sign in to Mainframe Cloud to see who is in this project/)).toBeVisible();
});

it('has a Members page from the first share on, also after signing out', async () => {
  localStorage.clear();
  showSettings();
  expect(await screen.findByRole('tab', { name: 'Bots' })).toBeVisible();
  expect(screen.queryByRole('tab', { name: 'Members' })).toBeNull();
  await act(() => signIn('owner'));
  expect(screen.getByRole('tab', { name: 'Members' })).toBeVisible();
  act(signOut);
  expect(screen.getByRole('tab', { name: 'Members' })).toBeVisible();
});

it('lets the owner allow voice with shared bots, and only shows a member what holds', async () => {
  await signIn('owner');
  const view = showSettings();
  const toggle = await screen.findByRole('switch', { name: 'Voice with shared bots' });
  expect(toggle).not.toBeChecked();
  await userEvent.click(toggle);
  await waitFor(() => expect(cloud.settings).toEqual({ sharedBotVoice: true, revision: 2 }));
  expect(toggle).toBeChecked();

  // Somebody turned it off on another computer, which this page has not read.
  cloud.settings = { sharedBotVoice: false, revision: 3 };
  await userEvent.click(toggle);
  expect(await screen.findByRole('alert')).toHaveTextContent('changed somewhere else');
  expect(toggle).not.toBeChecked();
  expect(cloud.settings.revision).toBe(3);
  view.unmount();

  await act(() => signIn('member'));
  cloud.settings = { sharedBotVoice: true, revision: 4 };
  showSettings();
  await waitFor(() => expect(screen.getByTestId('project-voice')).toHaveTextContent(/answers\.On$/));
  expect(screen.queryByRole('switch')).toBeNull();
});

it('says nothing about voice or templates in a shared project that has no shared bot or template', async () => {
  await signIn('owner');
  cloud.bot.removedAt = '2026-12-23T00:00:00Z';
  showSettings();
  expect(await screen.findByTestId('bot-row-iris')).toBeVisible();
  await waitFor(() => expect(screen.queryByText('Loading shared bots…')).toBeNull());
  expect(screen.queryByTestId('project-voice')).toBeNull();
  expect(screen.queryByText('Templates')).toBeNull();
});

it.each([
  ['owner', ['Create invitation link', 'Add project worker…', 'New bot…']],
  ['member', [undefined, undefined, 'New bot…']],
] as const)('keeps each tab’s add button on the tab line for the %s', async (role, labels) => {
  await signIn(role);
  showSettings();
  const line = (await screen.findByRole('tablist')).parentElement!;
  const shown = [];
  for (const [tab, ready] of [
    ['members', 'cloud-team-member-mem-olivia'],
    ['workers', 'project-workers-row-w'],
    ['bots', 'bot-row-atlas'],
  ] as const) {
    act(() => useProjectSettings.getState().open('p', tab));
    await screen.findByTestId(ready, {}, { timeout: 5_000 });
    shown.push(within(line).queryByRole('button')?.textContent);
  }
  expect(shown).toEqual(labels);
});

it('names a new coordinator in Cloud before replacing it here, and only once when the worker fails', async () => {
  await signIn('owner');
  net.answer = ({ path }) => (path.endsWith('/coordinator') ? refuse(500, 'Disk is full.') : undefined);
  showSettings();
  await openMenu('atlas');
  await userEvent.click(screen.getByTestId('coordinator-replace-open'));
  fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Ada' } });
  fireEvent.click(screen.getByTestId('coordinator-replace-confirm'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Disk is full.');
  expect(cloud.writes).toMatchObject([
    { method: 'PUT', path: '/v1/projects/north/coordinator', body: { name: 'Ada', revision: 4 } },
  ]);

  net.answer = () => undefined;
  fireEvent.click(screen.getByTestId('coordinator-replace-confirm'));
  await waitFor(() => expect(useProjectSettings.getState().projectId).toBeUndefined());
  expect(cloud.writes).toHaveLength(1);
  const replacement = { previousId: 'atlas', name: 'Ada', adapterId: 'claude', cloudRevision: 5 };
  const sent = writes().filter((r) => r.path.endsWith('/coordinator'));
  expect(sent.map((r) => r.body)).toEqual([replacement, replacement]);
});

it('starts sharing a private bot as a template from its own menu', async () => {
  await signIn('owner');
  showSettings();
  await openMenu('iris');
  await userEvent.click(screen.getByTestId('bot-share-iris'));
  expect(await screen.findByTestId('bot-template-review-shared')).toHaveTextContent('Check the palette.');
});

it.each<[string, () => Promise<void>, string]>([
  [
    'Cloud can’t be reached',
    async () => {
      cloud.offline = true;
      await refreshCloud();
    },
    'Offline',
  ],
  ['the sign-in ended', async () => useCloudAccount.setState({ account: null }), 'Your sign-in ended'],
])('never offers the private copy of shared instructions when %s', async (_, lose, notice) => {
  await signIn('owner');
  await lose();
  useProjectSettings.setState({ tab: 'general' });
  showSettings();
  expect(await screen.findByTestId('cloud-saved-notice')).toHaveTextContent(notice);
  expect(screen.queryByRole('textbox', { name: 'Project instructions' })).toBeNull();

  act(() => useProjectSettings.getState().open('p', 'bots'));
  expect(await screen.findByTestId('bot-row-iris')).toBeVisible();
  expect(screen.getByTestId('shared-bots-waiting')).toBeVisible();
  await openMenu('atlas');
  expect(screen.getByRole('menuitem', { name: /Replace/ })).toHaveAttribute('aria-disabled', 'true');
});

it('keeps an unsaved bot edit and an unsent note through an outage', async () => {
  await signIn('owner');
  showSettings();
  const lose = async (offline: boolean) => {
    cloud.offline = offline;
    await act(refreshCloud);
  };
  for (const id of ['shared', 'iris']) {
    await userEvent.click(await screen.findByTestId(`bot-row-${id}-open`));
    const instructions = await screen.findByLabelText('Instructions');
    await userEvent.type(instructions, ' Use blue.');
    await lose(true);
    expect(screen.getByLabelText<HTMLTextAreaElement>('Instructions').value).toMatch(/ Use blue\.$/);
    await lose(false);
    fireEvent.keyDown(screen.getByLabelText('Instructions'), { key: 'Escape' });
    expect(useConfirmBridge.getState().pending?.body).toMatch(/^Your changes to .* are not saved\.$/);
    act(() => useConfirmBridge.getState().resolve(true));
    await screen.findByTestId('bot-row-iris');
  }

  act(() => useProjectSettings.getState().open('p', 'general'));
  await userEvent.type(await screen.findByLabelText('New note'), 'Launch in March');
  await lose(true);
  expect(screen.queryByLabelText('New note')).toBeNull();
  await lose(false);
  expect(await screen.findByLabelText('New note')).toHaveValue('Launch in March');
  await userEvent.type(screen.getByLabelText('New note'), '{Enter}');
  await waitFor(() => expect(screen.getByLabelText('New note')).toHaveValue(''));
  expect(screen.getByLabelText('New note')).toHaveFocus();
});

it('keeps what the owner wrote before sharing in view, and shares the instructions only when asked', async () => {
  await signIn('owner');
  cloud.knowledge = { instructions: '', revision: 0, authorId: '', updatedAt: null, entries: [] };
  localStorage.setItem('mf:local-knowledge:' + JSON.stringify(['u1', 'local', 'p']), '["The launch is in March"]');
  useProjectSettings.setState({ tab: 'general' });
  showSettings();
  const own = await screen.findByTestId('project-instructions-own');
  expect(own).toHaveTextContent('Write in British English.');
  const notes = await screen.findByRole('list', { name: 'Your own notes' });
  expect(notes).toHaveTextContent('The launch is in March');
  expect(cloud.writes).toEqual([]);
  await userEvent.click(within(own).getByRole('button', { name: 'Share with everyone' }));
  expect(await screen.findByText('Write in British English.')).toBeVisible();
  expect(cloud.writes[0]?.body).toEqual({ revision: 0, instructions: 'Write in British English.' });
  expect(screen.queryByTestId('project-instructions-own')).toBeNull();
  await userEvent.click(within(notes).getByRole('button', { name: /^Remove note/ }));
  await userEvent.click(await screen.findByRole('button', { name: 'Remove note' }));
  await waitFor(() => expect(screen.queryByTestId('project-knowledge-own')).toBeNull());
  expect(cloud.writes).toHaveLength(1);
});

it('keeps the typed note and retries against the version shown after a conflict', async () => {
  await signIn('owner');
  const entry = { id: 'launch', text: 'March', authorId: 'mem-james' };
  cloud.knowledge = { ...cloud.knowledge, entries: [entry] };
  useProjectSettings.setState({ tab: 'general' });
  showSettings();
  await userEvent.click(await screen.findByText('March'));
  const field = screen.getByLabelText('Edit note');
  fireEvent.change(field, { target: { value: 'April' } });
  entry.text = 'May';
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(await screen.findByText(/changed to .*May/)).toBeVisible();
  expect(field).toHaveValue('April');
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(await screen.findByRole('button', { name: 'April' })).toBeVisible();
});
