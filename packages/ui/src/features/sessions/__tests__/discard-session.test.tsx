/** Discarding a temporary session from the real sidebar: it asks once when something would be lost, on either worker. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { resetHostForTesting } from '@/lib/host';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';
import { useConfirmBridge } from '@/lib/confirm-bridge';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { useWorkerSessions } from '../runtime/worker-sessions';
import { clearDiscardStarted } from '../sidebar/use-archive-session';
import { chat, installWorkers, project, show, workers } from './workers-fixture';

const { local, den } = workers;
const question = () => screen.queryByRole('alertdialog');
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 60)));

beforeEach(async () => {
  localStorage.clear();
  clearDiscardStarted('own');
  useWorkerSessions.setState({ workers: {} });
  useSidebarPrefs.setState({ folded: { p: false, q: false }, hiddenProjects: [] });
  await installWorkers();
  local.projects = [project('p', 'Garden')];
  den.projects = [project('q', 'Studio')];
});

afterEach(() => {
  cleanup();
  useConfirmBridge.getState().resolve(false);
  resetHostForTesting();
  vi.unstubAllGlobals();
});

type Place = 'here' | 'elsewhere';

async function open(place: Place, held: Partial<Chat>) {
  local.chats = [chat('own', 'Plans', 'p', 20, { temporary: true, ...(place === 'here' && held) })];
  den.chats = [chat('other', 'Ideas', 'q', 30, { temporary: true, ...(place === 'elsewhere' && held) })];
  render(<ConfirmDialogHost />);
  show();
  const other = await screen.findByTestId('worker-session-den-other');
  const own = await screen.findByTestId('sessions-row');
  return place === 'here' ? own : other;
}

async function discard(row: HTMLElement, place: Place, from: 'menu' | 'hover') {
  if (from === 'menu') {
    fireEvent.contextMenu(row);
    fireEvent.click(
      await screen.findByTestId(place === 'here' ? 'sessions-ctx-archive' : 'worker-session-ctx-archive'),
    );
  } else {
    fireEvent.mouseEnter(row);
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
  }
  await settle();
}

const EMPTY = { title: undefined };
const paths = [
  ['here', 'menu'],
  ['here', 'hover'],
  ['elsewhere', 'menu'],
  ['elsewhere', 'hover'],
] as const;

it.each(paths)('asks before a session with messages goes for good (%s, %s)', async (place, from) => {
  const worker = place === 'here' ? local : den;
  const id = place === 'here' ? 'own' : 'other';
  const row = await open(place, {});
  await discard(row, place, from);
  expect(question()).toHaveAccessibleName('Discard this session?');
  expect(question()).toHaveTextContent(place === 'here' ? 'Plans' : 'Ideas');
  expect(question()).toHaveTextContent('Its messages and attachments are deleted for good.');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await settle();
  expect(worker.changes).toEqual([]);

  await discard(row, place, from);
  fireEvent.click(within(question()!).getByRole('button', { name: 'Discard' }));
  await waitFor(() => expect(worker.changes).toEqual([`POST /api/chats/${id}/discard`]));
});

it.each(['here', 'elsewhere'] as const)(
  'follows only a session it names through a switch of workers (%s)',
  async (place) => {
    await discard(await open(place, {}), place, 'menu');
    const discardIt = within(question()!).getByRole('button', { name: 'Discard' });
    const before = getActiveDaemon();
    act(() => setActiveDaemon({ ...before, id: 'studio' }));
    if (place === 'here') expect(question()).toBeNull();
    fireEvent.click(discardIt);
    await settle();
    setActiveDaemon(before);
    expect(local.changes).toEqual([]);
    expect(den.changes).toEqual(place === 'here' ? [] : ['POST /api/chats/other/discard']);
  },
);

it.each(paths)('discards an empty session without a question (%s, %s)', async (place, from) => {
  const row = await open(place, EMPTY);
  await discard(row, place, from);
  expect(question()).toBeNull();
  await waitFor(() => expect((place === 'here' ? local : den).changes).toHaveLength(1));
});

it.each<[string, Partial<Chat>, string]>([
  [
    'is working',
    { ...EMPTY, displayStatus: 'working' },
    'Discarding stops this session and its background tasks. Its messages and attachments are deleted for good.',
  ],
  [
    'waits for you',
    { ...EMPTY, displayStatus: 'waiting' },
    'Discarding stops this session and its background tasks. Its messages and attachments are deleted for good.',
  ],
  [
    'has a side chat and its own folder',
    { sideChatId: 'side', noProject: true },
    'Its messages, attachments, side chat and the files in its own folder are deleted for good.',
  ],
])('says what is lost when it %s', async (_when, held, words) => {
  await discard(await open('elsewhere', held), 'elsewhere', 'menu');
  expect(question()).toHaveTextContent(words);
});
