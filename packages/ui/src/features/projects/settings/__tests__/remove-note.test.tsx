/** Removing a note: at once, with Undo, on whichever worker the person is by then. */
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Toaster } from '@/components/ui/sonner';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { finishDeletes } from '../../../undo-delete/delete-with-undo';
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
  render(<Toaster />);
});
afterEach(async () => {
  switchTo('local');
  act(() => void toast.dismiss());
  act(signOut);
  cleanup();
  vi.unstubAllGlobals();
  // Let Sonner’s exit timer finish before teardown.
  await new Promise((resolve) => setTimeout(resolve, 250));
});

const switchTo = (id: string) => act(() => setActiveDaemon({ ...getActiveDaemon(), id }));
async function remove(list: string) {
  const notes = await screen.findByRole('list', { name: list });
  await userEvent.click(within(notes).getByRole('button', { name: `Remove note: ${LAUNCH}` }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  await waitFor(() => expect(screen.queryByText(LAUNCH)).toBeNull());
  return screen.findByRole('button', { name: 'Undo' });
}

it.each([
  ['a private note', null, 'Project knowledge'],
  ['an “Only you” note', 'u1', 'Your own notes'],
])('puts %s back where it was, also from another worker', async (_what, owner, list) => {
  if (owner) await signIn('owner');
  keep(owner, 'First', LAUNCH, 'Last');
  showSettings();
  const undo = await remove(list);
  switchTo('studio');
  await userEvent.click(undo);

  switchTo('local');
  const notes = await screen.findByRole('list', { name: list });
  const texts = within(notes).getAllByRole('button', { name: /^Remove note/ });
  expect(texts.map((button) => button.getAttribute('aria-label'))).toEqual([
    'Remove note: First',
    `Remove note: ${LAUNCH}`,
    'Remove note: Last',
  ]);
});

it('removes a shared note for everyone only once Undo is over, from any worker', async () => {
  await signIn('owner');
  const entries = [{ id: 'launch', text: LAUNCH, authorId: 'mem-james' }];
  cloud.knowledge = { ...cloud.knowledge, entries };
  showSettings();
  await remove('Project knowledge');
  switchTo('studio');
  expect(screen.queryByText(LAUNCH)).toBeNull();
  expect(cloud.writes).toEqual([]);
  await act(() => finishDeletes(() => true));
  expect(cloud.writes).toMatchObject([{ method: 'DELETE', path: expect.stringMatching(/\/entries\/launch$/) }]);
  expect(screen.queryByText(LAUNCH)).toBeNull();
});

it('says so when the note changed in another window meanwhile, and shows the note as it is now', async () => {
  keep(null, LAUNCH);
  showSettings();
  const button = await screen.findByRole('button', { name: `Remove note: ${LAUNCH}` });
  keep(null, 'The launch is in April');
  await userEvent.click(button);
  expect(await screen.findByText('This note was removed or changed. Check the latest notes.')).toBeInTheDocument();
  expect(screen.getByText('The launch is in April')).toBeInTheDocument();
});
