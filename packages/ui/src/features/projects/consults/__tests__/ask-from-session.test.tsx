/** Asking a project bot from a session that isn't the coordinator's, through the real composer and session runtime. */
import {
  aui,
  flush,
  mount,
  openDraft,
  PORT,
  prompt,
  switchTo,
} from '../../../sessions/runtime/__tests__/sessions-runtime-fixture';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { useAuiState } from '@assistant-ui/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { BotDirectory } from '@qlan-ro/mainframe-types';
import { fieldText, findField, pressKey, typeInto } from '@/features/chat/composer/__tests__/composer-field-driver';
import { ChatThread } from '@/features/chat/thread/ChatThread';
import { ApiRequestError } from '@/lib/api/http';
import { projectBots } from '@/lib/api/project-bots';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { createAcpSession } from '@/lib/daemon/acp-sessions';
import { resetBotDirectories } from '../../bot-directory';
import { BotWorkspace } from '../../BotWorkspace';
import { attentionSession } from '../consult-chats';
import { useExchangeAnchors } from '../exchange-anchors';

vi.mock('@/lib/api/project-bots', () => ({
  projectBots: { list: vi.fn(), consults: vi.fn(), consult: vi.fn(), handoffs: vi.fn(), consultDrafts: vi.fn() },
}));

const bot = {
  instructions: '',
  adapterId: null,
  model: null,
  shared: false,
  skills: [],
  delegation: 'ask',
  memory: '',
};
const directory = {
  revision: 1,
  projectInstructions: '',
  myInstructions: '',
  bots: [
    { ...bot, id: 'atlas', name: 'Atlas', chatId: 'home', coordinator: true, removedAt: null },
    { ...bot, id: 'finch', name: 'Finch', chatId: null, coordinator: false, removedAt: null },
  ],
} as unknown as BotDirectory;
const api = vi.mocked(projectBots);

beforeEach(() => {
  resetBotDirectories();
  localStorage.clear();
  useExchangeAnchors.setState({ bySession: {} });
  api.list.mockResolvedValue(directory);
  api.handoffs.mockResolvedValue([]);
  api.consults.mockRejectedValue(new ApiRequestError('Reopen the current project Home.', [], 409));
  api.consult.mockReset().mockResolvedValue({ chatId: 'answer-1' });
});

function Session() {
  const conversation = useAuiState((s) => s.threadListItem?.remoteId ?? s.threads.mainThreadId);
  return (
    <BotWorkspace conversation={conversation}>
      <ChatThread />
    </BotWorkspace>
  );
}

async function ask(question: string) {
  const field = await findField();
  await waitFor(() => expect(field.isConnected && field.getAttribute('contenteditable')).toBe('true'));
  act(() => field.focus());
  typeInto(field, '@Fin');
  fireEvent.click(await screen.findByTestId('composer-bot-item-finch'));
  typeInto(field, question);
  await act(async () => void pressKey(field, 'Enter'));
  await flush();
  return field;
}

it('asks from an ordinary session, sending only the question, and shows it in that session', async () => {
  mount(<Session />);
  await switchTo('ordinary');
  const field = await ask('Which date is right?');
  expect(api.consult.mock.calls).toEqual([
    [PORT, 'p1', 'finch', expect.objectContaining({ homeChatId: 'ordinary', question: 'Which date is right?' })],
  ]);
  expect(prompt).not.toHaveBeenCalled();
  expect(await screen.findByLabelText('Reply from Finch')).toHaveTextContent('@Finch Which date is right?');
  expect(fieldText(field)).toBe('');
  expect(screen.queryByTestId('consult-reload')).toBeNull();
  expect(attentionSession(getActiveDaemon().id, 'answer-1')).toBe('ordinary');
});

it('starts the session first when the question comes from a draft, then asks from its new chat', async () => {
  mount(<Session />);
  const draft = await openDraft();
  await ask('Which date is right?');
  const chatId = aui().threads.item({ id: draft }).getState().remoteId;
  expect(createAcpSession).toHaveBeenCalledTimes(1);
  expect(chatId).toMatch(/^chat-/);
  expect(api.consult.mock.calls).toEqual([
    [PORT, 'p1', 'finch', expect.objectContaining({ homeChatId: chatId, question: 'Which date is right?' })],
  ]);
  expect(prompt).not.toHaveBeenCalled();
  expect(await screen.findByLabelText('Reply from Finch')).toHaveTextContent('@Finch Which date is right?');
});

it.each([
  [
    'an older worker, which takes them only from the coordinator’s chat',
    directory,
    'This worker takes questions for Finch only from Atlas’s chat. Ask there, or update the worker.',
  ],
  [
    'a current worker, which refuses only a closed chat',
    { ...directory, coordinatorRevision: 0 },
    'An archived, temporary or moved chat can’t ask a bot. Ask Finch from another chat in this project.',
  ],
])('keeps the question and says where to ask when refused by %s', async (_, listed, message) => {
  api.list.mockResolvedValue(listed);
  api.consult.mockRejectedValue(new ApiRequestError('Reopen the current project Home.', [], 409));
  mount(<Session />);
  await switchTo('ordinary');
  const field = await ask('Which date is right?');
  expect(await screen.findByRole('alert')).toHaveTextContent(message);
  expect(fieldText(field)).toContain('Which date is right?');
  expect(screen.queryByLabelText('Reply from Finch')).toBeNull();
});

it('sends nothing when the draft’s session can’t start', async () => {
  vi.mocked(createAcpSession).mockRejectedValue(new Error('offline'));
  mount(<Session />);
  await openDraft();
  const field = await ask('Which date is right?');
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t start this session. Nothing was sent.');
  expect(fieldText(field)).toContain('Which date is right?');
  expect(api.consult).not.toHaveBeenCalled();
});
