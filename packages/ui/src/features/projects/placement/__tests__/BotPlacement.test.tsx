import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BotDirectory, ProjectBot } from '@qlan-ro/mainframe-types';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { BotPlacement } from '../BotPlacement';
import { answerWorkerProject, useProjectQuestion } from '../choose-project';
import { addRemoteBot, readPlacement, setDefaultWorker, usePlacement } from '../placement-store';

vi.mock('@/lib/host', () => ({
  getHost: () => ({
    daemons: {
      list: async () => [{ id: 'studio', kind: 'remote', label: 'Studio', host: 'studio.example' }],
      getToken: async () => 'studio-token',
    },
  }),
}));

const bot: ProjectBot = {
  id: 'iris',
  name: 'Iris',
  coordinator: false,
  instructions: '',
  skills: [],
  delegation: 'ask',
  adapterId: 'claude',
  model: null,
  chatId: null,
  shared: false,
  memory: '',
  removedAt: null,
};
const directory = (homeChatId: string | null): BotDirectory => ({
  revision: 1,
  projectInstructions: '',
  myInstructions: '',
  bots: [
    { ...bot, id: 'atlas', name: 'Atlas', coordinator: true, chatId: homeChatId },
    bot,
    { ...bot, id: 'designer', name: 'Designer', shared: true },
  ],
});
let homeStarted = false;

beforeEach(() => {
  localStorage.clear();
  usePlacement.setState(readPlacement());
  setActiveDaemon({ id: 'local', kind: 'local', label: 'This Mac', baseUrl: 'http://127.0.0.1:1', token: null });
  vi.stubGlobal('fetch', async () => {
    const chat = { id: 'home', projectId: 'p', totalTokensInput: homeStarted ? 12 : 0 };
    return new Response(JSON.stringify({ success: true, data: chat }));
  });
});

afterEach(() => vi.unstubAllGlobals());

it('lets the person place an empty coordinator, and lists only their private specialists with their workers', async () => {
  setDefaultWorker('studio');
  addRemoteBot(
    { workerId: 'local', projectId: 'p' },
    { workerId: 'studio', projectId: 'sp', botId: 'finch', name: 'Finch' },
  );
  render(<BotPlacement projectId="p" projectName="Northwind" directory={directory('home')} />);

  expect(screen.getByRole('combobox', { name: 'Coordinator' })).toBeEnabled();
  expect(await screen.findByTestId('placement-bot-finch')).toHaveTextContent('FinchStudio');
  expect(screen.getByTestId('placement-bot-iris')).toHaveTextContent('IrisThis Mac');
  expect(screen.queryByTestId('placement-bot-designer')).toBeNull();
  expect(screen.queryByTestId('placement-coordinator-pinned')).toBeNull();
});

it('locks the coordinator to the worker where its conversation already has a message', async () => {
  homeStarted = true;
  setDefaultWorker('studio');
  render(<BotPlacement projectId="p" projectName="Northwind" directory={directory('home')} />);

  expect(await screen.findByTestId('placement-coordinator-pinned')).toHaveTextContent(
    'Your conversation started on This Mac and stays there.',
  );
  expect(screen.getByRole('combobox', { name: 'Coordinator' })).toBeDisabled();
});

it('on a Home elsewhere, asks which This Mac project to link before listing its bots', async () => {
  setActiveDaemon({ id: 'studio', kind: 'remote', label: 'Studio', baseUrl: 'https://studio.example', token: 't' });
  render(<BotPlacement projectId="sp" projectName="Northwind" directory={directory('home')} />);

  fireEvent.click(screen.getByTestId('placement-mac-link-choose'));
  expect(useProjectQuestion.getState().pending).toMatchObject({
    workerId: 'local',
    origin: { workerId: 'studio', projectId: 'sp' },
  });
  act(() => answerWorkerProject(undefined));
  expect(screen.getByTestId('placement-mac-link')).toHaveTextContent('Link a project on This Mac');
  fireEvent.click(screen.getByTestId('placement-mac-link-choose'));
  await act(async () => answerWorkerProject('p'));
  expect(screen.getByTestId('placement-mac-link')).toHaveTextContent('Home here can ask your private bots');
});
