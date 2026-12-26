/** What the owner of a shared project does with its shared bots, from Project settings. */
import { useConfirmBridge } from '@/lib/confirm-bridge';
import { useProjectSettings } from '../../project-settings-store';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { refreshSharedBots } from '../../../shared-bots/bots';
import { cloud, signIn, signOut } from './cloud-net';
import { resetNet, showSettings } from './worker-net';

vi.mock('@/lib/host', () => ({ getHost: () => ({ daemons: { list: async () => [], getToken: async () => null } }) }));
vi.mock('@/lib/session-nav', () => ({ openSessionById: () => true, openSessionOn: vi.fn(async () => true) }));
vi.mock('@/lib/api/projects', () => ({ getProjectFolders: async () => [] }));
vi.mock('../../../sessions/runtime/use-thread-items', () => ({ useThreadItems: () => [] }));

beforeEach(resetNet);
afterEach(() => {
  act(signOut);
  vi.unstubAllGlobals();
});

async function openEdit(bot: Partial<typeof cloud.bot> = {}) {
  await signIn('owner');
  Object.assign(cloud.bot, bot);
  showSettings();
  const row = await screen.findByTestId('bot-row-shared');
  await userEvent.click(within(row).getByTestId('bot-row-shared-open'));
  return screen.findByRole('textbox', { name: 'Instructions' });
}
const readers = () => screen.queryByTestId('shared-bot-edit-new-readers');
const save = () => userEvent.click(screen.getByTestId('shared-bot-edit-save'));

it('changes a shared bot, and keeps everything the owner didn’t touch', async () => {
  const instructions = await openEdit({ model: 'opus' });
  expect(instructions).toHaveValue('Follow the brand guide.');
  expect(screen.getByTestId('shared-bot-edit-save')).toHaveAttribute('aria-disabled', 'true');
  await userEvent.type(instructions, ' Use sentence case.');
  expect(readers()).toBeNull();
  await userEvent.type(screen.getByLabelText('What it is for'), 'Review designs');
  await save();
  await waitFor(() => expect(screen.queryByTestId('shared-bot-edit-shared')).toBeNull());
  expect(cloud.writes[0]?.body).toEqual({
    revision: 1,
    name: 'Designer',
    purpose: 'Review designs',
    instructions: 'Follow the brand guide. Use sentence case.',
    model: 'opus',
    audience: 'project',
    membershipIds: [],
  });
});

it('says who will be able to read earlier conversations before the owner lets them in', async () => {
  await openEdit({ audience: 'selected', membershipIds: [] });
  expect(readers()).toBeNull();
  await userEvent.click(screen.getByTestId('shared-bot-audience-project'));
  expect(readers()).toHaveTextContent(
    'Olivia will be able to read every conversation with Designer, including the earlier ones.',
  );
  await userEvent.click(screen.getByTestId('shared-bot-audience-selected'));
  expect(readers()).toBeNull();
  await userEvent.click(screen.getByRole('checkbox', { name: 'Olivia' }));
  expect(readers()).toHaveTextContent(/^Olivia will be able to read/);
  expect(cloud.writes).toEqual([]);
  await save();
  await waitFor(() => expect(cloud.bot).toMatchObject({ audience: 'selected', membershipIds: ['mem-olivia'] }));
});

it('never saves over a change someone else made meanwhile, and lets the owner decide', async () => {
  const instructions = await openEdit();
  await userEvent.type(instructions, ' Mine.');
  Object.assign(cloud.bot, { revision: 2, instructions: 'Theirs.' });
  await save();
  const conflict = await screen.findByTestId('shared-bot-edit-conflict');
  expect(conflict).toHaveTextContent('Theirs.');
  expect(cloud.bot.instructions).toBe('Theirs.');
  await userEvent.click(within(conflict).getByRole('button', { name: 'Keep editing mine' }));
  expect(instructions).toHaveValue('Follow the brand guide. Mine.');
  await save();
  await waitFor(() => expect(cloud.bot).toMatchObject({ instructions: 'Follow the brand guide. Mine.', revision: 3 }));
});

it('takes over the saved version when the owner drops their own', async () => {
  const instructions = await openEdit();
  await userEvent.type(instructions, ' Mine.');
  Object.assign(cloud.bot, { revision: 2, instructions: 'Theirs.' });
  await save();
  await userEvent.click(await screen.findByRole('button', { name: 'Discard mine' }));
  expect(instructions).toHaveValue('Theirs.');
  expect(screen.getByTestId('shared-bot-edit-save')).toHaveAttribute('aria-disabled', 'true');
});

it('removes a shared bot once the owner has seen its latest state', async () => {
  await signIn('owner');
  showSettings();
  const row = await screen.findByTestId('bot-row-shared');
  cloud.bot.revision = 2;
  await userEvent.click(within(row).getByTestId('bot-row-shared-open'));
  await userEvent.click(await screen.findByTestId('bot-menu-shared'));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Remove…' }));
  expect(screen.getByTestId('shared-bot-remove')).toHaveTextContent('can still read its conversations');
  await userEvent.click(screen.getByTestId('shared-bot-remove-confirm'));
  expect(await screen.findByText(/Designer was changed just now/)).toBeVisible();
  expect(cloud.bot.removedAt).toBeNull();
  await userEvent.click(screen.getByTestId('shared-bot-remove-confirm'));
  await waitFor(() => expect(screen.queryByTestId('shared-bot-remove')).toBeNull());
  await act(async () => void (await refreshSharedBots('p')));
  expect(screen.queryByTestId('bot-row-shared')).toBeNull();
});

it.each(['shared', 'iris'])('keeps unsaved edits when leaving %s through the sidebar', async (id) => {
  await signIn('owner');
  const view = showSettings();
  await userEvent.click(await screen.findByTestId(`bot-row-${id}-open`));
  fireEvent.change(await screen.findByLabelText('Instructions'), { target: { value: 'My draft' } });
  if (id === 'iris') fireEvent.change(screen.getByLabelText('Memory'), { target: { value: 'Remember this' } });
  view.unmount();
  act(() => useProjectSettings.getState().open('p', 'bots'));
  showSettings();
  await userEvent.click(await screen.findByTestId(`bot-row-${id}-open`));
  expect(await screen.findByLabelText('Instructions')).toHaveValue('My draft');
  if (id === 'iris') expect(screen.getByLabelText('Memory')).toHaveValue('Remember this');
  fireEvent.keyDown(screen.getByLabelText('Instructions'), { key: 'Escape' });
  act(() => useConfirmBridge.getState().resolve(true));
  await screen.findByTestId(`bot-row-${id}`);
});
