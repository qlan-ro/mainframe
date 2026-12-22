import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BotDirectory, ProjectBot } from '@qlan-ro/mainframe-types';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { BotPlacement } from '../BotPlacement';
import { addRemoteBot, readPlacement, usePlacement } from '../placement-store';

vi.mock('@/lib/host', () => ({
  getHost: () => ({
    daemons: {
      list: async () => [{ id: 'studio', kind: 'remote', label: 'Studio', host: 'studio.example' }],
      getToken: async () => 'studio-token',
    },
  }),
}));

const finch: ProjectBot = {
  id: 'finch',
  name: 'Finch',
  coordinator: false,
  instructions: 'Review designs.',
  skills: [],
  delegation: 'ask',
  adapterId: 'claude',
  model: null,
  chatId: 'direct',
  shared: false,
  memory: '',
  removedAt: null,
};
const here: BotDirectory = { revision: 0, projectInstructions: '', myInstructions: '', bots: [] };
let requests: { url: string; method: string; body?: unknown }[];
let saveAnswer: Response;

beforeEach(() => {
  localStorage.clear();
  usePlacement.setState(readPlacement());
  setActiveDaemon({ id: 'local', kind: 'local', label: 'This Mac', baseUrl: 'http://127.0.0.1:1', token: null });
  addRemoteBot(
    { workerId: 'local', projectId: 'p' },
    { workerId: 'studio', projectId: 'sp', botId: 'finch', name: 'Finch' },
  );
  requests = [];
  saveAnswer = Response.json({ success: true, data: { ...finch, delegation: 'manual' } });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    requests.push({ url, method: init.method ?? 'GET', body });
    if (init.method === 'PUT') return saveAnswer;
    return Response.json({ success: true, data: { ...here, bots: [finch] } });
  });
});

afterEach(() => vi.unstubAllGlobals());

async function openFinch() {
  render(<BotPlacement projectId="p" projectName="Northwind" directory={here} />);
  fireEvent.click(await screen.findByTestId('specialist-edit-finch'));
  return screen.findByTestId('specialist-instructions-input');
}

it('saves the mode and instructions on the specialist’s own worker over the values it read', async () => {
  const input = await openFinch();
  expect(input).toHaveValue('Review designs.');
  expect(screen.queryByText(/Automatic/)).toBeNull();
  fireEvent.click(screen.getByTestId('specialist-mode-manual'));
  expect(screen.getByTestId('specialist-mode-help')).toHaveTextContent('never proposes work for Finch');
  fireEvent.change(input, { target: { value: 'Review copy.' } });
  fireEvent.click(screen.getByTestId('specialist-settings-save'));

  expect(await screen.findByTestId('specialist-edit-finch')).toHaveAttribute('aria-expanded', 'false');
  const saved = requests.find((r) => r.method === 'PUT');
  expect(saved?.url).toMatch(/studio\.example.*\/api\/projects\/sp\/bots\/finch\/settings$/);
  expect(saved?.body).toEqual({
    instructions: 'Review copy.',
    delegation: 'manual',
    previous: { instructions: 'Review designs.', delegation: 'ask' },
  });
});

it('keeps the editor open with the worker’s reason when the settings changed meanwhile', async () => {
  const stale = 'Finch’s settings changed since you opened them. Reopen them to see the current ones.';
  saveAnswer = Response.json({ success: false, error: stale }, { status: 409 });
  await openFinch();
  fireEvent.click(screen.getByTestId('specialist-settings-save'));

  expect(await screen.findByRole('alert')).toHaveTextContent(stale);
  expect(screen.getByTestId('specialist-settings-reload')).toBeInTheDocument();
});
