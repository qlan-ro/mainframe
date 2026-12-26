/** Removing a note: which worker the question belongs to, and what it says when nothing was removed. */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';
import { useConfirmBridge } from '@/lib/confirm-bridge';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useProjectSettings } from '../../project-settings-store';
import { cloud, signIn, signOut } from './cloud-net';
import { resetNet, showSettings } from './worker-net';

vi.mock('@/lib/host', () => ({ getHost: () => ({ daemons: { list: async () => [], getToken: async () => null } }) }));
vi.mock('@/lib/session-nav', () => ({ openSessionById: () => true, openSessionOn: vi.fn(async () => true) }));
vi.mock('@/lib/api/projects', () => ({ getProjectFolders: async () => [] }));
vi.mock('../../../sessions/runtime/use-thread-items', () => ({ useThreadItems: () => [] }));

const LAUNCH = 'The launch is in March';
const keep = (accountId: string | null, ...notes: string[]) =>
  localStorage.setItem('mf:local-knowledge:' + JSON.stringify([accountId, 'local', 'p']), JSON.stringify(notes));

beforeEach(() => {
  resetNet();
  useProjectSettings.setState({ tab: 'general' });
  render(<ConfirmDialogHost />);
});
afterEach(() => {
  act(() => useConfirmBridge.getState().resolve(false));
  act(signOut);
  vi.unstubAllGlobals();
});

const switchTo = (id: string) => act(() => setActiveDaemon({ ...getActiveDaemon(), id }));
async function askToRemove(list: string) {
  const notes = await screen.findByRole('list', { name: list });
  await userEvent.click(within(notes).getByRole('button', { name: `Remove note: ${LAUNCH}` }));
  return screen.findByRole('button', { name: 'Remove note' });
}

it.each([
  ['a private note', null, 'Project knowledge'],
  ['an “Only you” note', 'u1', 'Your own notes'],
])('drops the question about %s with its worker, and removes it once asked there again', async (_what, owner, list) => {
  if (owner) await signIn('owner');
  keep(owner, LAUNCH);
  showSettings();
  await askToRemove(list);
  switchTo('studio');
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());

  switchTo('local');
  await userEvent.click(await askToRemove(list));
  await waitFor(() => expect(screen.queryByText(LAUNCH)).toBeNull());
});

it('keeps the question about a shared note, which Cloud removes from any worker', async () => {
  await signIn('owner');
  const entries = [{ id: 'launch', text: LAUNCH, authorId: 'mem-james' }];
  cloud.knowledge = { ...cloud.knowledge, entries };
  showSettings();
  const confirm = await askToRemove('Project knowledge');
  switchTo('studio');
  await userEvent.click(confirm);
  await waitFor(() => expect(screen.queryByText(LAUNCH)).toBeNull());
  expect(cloud.writes).toMatchObject([{ method: 'DELETE', path: expect.stringMatching(/\/entries\/launch$/) }]);
});

it('says so when the note changed in another window meanwhile, and shows the note as it is now', async () => {
  keep(null, LAUNCH);
  showSettings();
  const confirm = await askToRemove('Project knowledge');
  keep(null, 'The launch is in April');
  await userEvent.click(confirm);
  expect(await screen.findByText('This note was removed or changed. Check the latest notes.')).toBeVisible();
  expect(screen.getByText('The launch is in April')).toBeInTheDocument();
});
