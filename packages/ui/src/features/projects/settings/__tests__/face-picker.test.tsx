/** The face in a bot's settings, on this worker and on another. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BotFace } from '@qlan-ro/mainframe-types';
import { Toaster } from '@/components/ui/sonner';
import { resetBotDirectories } from '../../bot-directory';
import { addRemoteBot } from '../../placement/placement-store';
import { net, refuse, resetNet, showSettings, writes } from './worker-net';

vi.mock('@/lib/host', () => ({
  getHost: () => ({
    daemons: {
      list: async () => [{ id: 'studio', kind: 'remote', label: 'Studio', host: 'studio.example' }],
      getToken: async () => 'studio-token',
    },
  }),
}));
vi.mock('../../../sessions/runtime/use-thread-items', () => ({ useThreadItems: () => [] }));

beforeEach(() => {
  resetNet();
  addRemoteBot(
    { workerId: 'local', projectId: 'p' },
    { workerId: 'studio', projectId: 'sp', botId: 'finch', name: 'Finch' },
  );
});
afterEach(() => vi.unstubAllGlobals());

/** Each worker keeps the face it was sent, as a restarted app would read it. */
function keepFaces() {
  net.answer = ({ method, path, worker, body }) => {
    const id = /\/bots\/([^/]+)\/face$/.exec(path)?.[1];
    if (method !== 'PUT' || !id) return;
    const { face } = body as { face: BotFace };
    const list = net.bots[worker];
    net.bots[worker] = { ...list, bots: list.bots.map((bot) => (bot.id === id ? { ...bot, face } : bot)) };
    return Response.json({ success: true, data: net.bots[worker].bots.find((bot) => bot.id === id) });
  };
}

async function open(name: string) {
  await userEvent.click(await screen.findByTestId(`bot-row-${name.toLowerCase()}-open`));
  return screen.findByRole('button', { name: `Change the face of ${name}` });
}
const shown = (button: HTMLElement) => button.querySelector('img')?.dataset.face;

it.each([
  ['Iris', 'milo', '/api/projects/p/bots/iris/face', 'local'],
  ['Finch', 'dash', '/api/projects/sp/bots/finch/face', 'studio'],
  ['Coordinator', 'pip', '/api/projects/p/bots/coordinator/face', 'local'],
])('gives %s another face, which is still there after a reload', async (name, before, path, worker) => {
  keepFaces();
  const view = showSettings();
  const button = await open(name);
  await waitFor(() => expect(shown(button)).toBe(before));
  await userEvent.click(button);
  const choices = within(await screen.findByRole('radiogroup', { name: 'Face' }));
  expect(choices.getAllByRole('radio').map((choice) => choice.getAttribute('aria-label'))).toEqual([
    'Blue face',
    'Green face',
    'Orange face',
    'Red face',
    'Purple face',
  ]);
  await userEvent.click(choices.getByRole('radio', { name: 'Red face' }));
  await waitFor(() => expect(choices.getByRole('radio', { name: 'Red face' })).toBeChecked());
  expect(writes()).toMatchObject([{ worker, path, body: { face: 'nova' } }]);

  view.unmount();
  resetBotDirectories();
  showSettings();
  const again = await open(name);
  await waitFor(() => expect(shown(again)).toBe('nova'));
});

it('shows a pick at once and sends picks made during a slow save one after another', async () => {
  keepFaces();
  const saves: (() => void)[] = [];
  const direct = globalThis.fetch;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') await new Promise<void>((resolve) => saves.push(resolve));
    return direct(url, init);
  });
  showSettings();
  const button = await open('Iris');
  await userEvent.click(button);
  const choice = (name: string) => screen.getByRole('radio', { name });
  await userEvent.click(choice('Red face'));
  expect(choice('Red face')).toBeChecked();
  await userEvent.click(choice('Green face'));
  expect(choice('Green face')).toBeChecked();
  expect(saves).toHaveLength(1);
  saves[0]!();
  await waitFor(() => expect(saves).toHaveLength(2));
  expect(shown(button)).toBe('milo');
  saves[1]!();
  await waitFor(() => expect(writes().map(({ body }) => body)).toEqual([{ face: 'nova' }, { face: 'milo' }]));
  await waitFor(() => expect(net.bots.local.bots[1]!.face).toBe('milo'));
  expect(shown(button)).toBe('milo');
});

it('keeps the face and says so when the worker refuses', async () => {
  net.answer = ({ method }) => (method === 'PUT' ? refuse(500, 'The disk is full.') : undefined);
  render(<Toaster />);
  showSettings();
  const button = await open('Iris');
  await userEvent.click(button);
  await userEvent.click(await screen.findByRole('radio', { name: 'Red face' }));
  expect(await screen.findByText('Couldn’t change the face of Iris')).toBeVisible();
  expect(shown(button)).toBe('milo');
});

it('shows a bot on an offline worker with no picker', async () => {
  net.offline = true;
  showSettings();
  await userEvent.click(await screen.findByTestId('bot-row-finch-open'));
  expect(await screen.findByRole('heading', { name: 'Finch' })).toBeVisible();
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Change the face of Finch' })).toBeNull());
});
