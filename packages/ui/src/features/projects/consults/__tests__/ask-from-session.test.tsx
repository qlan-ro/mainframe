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
import { createAcpSession } from '@/lib/daemon/acp-sessions';
import { resetBotDirectories } from '../../bot-directory';
import { BotWorkspace } from '../../BotWorkspace';
import { patchDraftConfig } from '../../../sessions/runtime/draft-config';
import { taskId } from '@/features/chat/composer/draft-content/compose-message';
import { useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { useExchangeAnchors } from '../exchange-anchors';

vi.mock('@/lib/api/project-bots', () => ({
  projectBots: { list: vi.fn(), consults: vi.fn(), consult: vi.fn(), handoffs: vi.fn(), consultDrafts: vi.fn() },
}));

const bot = {
  projectId: 'p1',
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
    { ...bot, id: 'coordinator', name: 'Coordinator', chatId: 'home', coordinator: true, removedAt: null },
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
  api.consults.mockRejectedValue(
    new ApiRequestError('This isn’t available from this chat. Reopen the project’s Home.', [], 409),
  );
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
});

it('starts the session first when the question comes from a draft, then asks from its new chat', async () => {
  mount(<Session />);
  const draft = await openDraft();
  const field = await ask('Which date is right?');
  const chatId = aui().threads.item({ id: draft }).getState().remoteId;
  expect(createAcpSession).toHaveBeenCalledTimes(1);
  expect(chatId).toMatch(/^chat-/);
  expect(api.consult.mock.calls).toEqual([
    [PORT, 'p1', 'finch', expect.objectContaining({ homeChatId: chatId, question: 'Which date is right?' })],
  ]);
  expect(prompt).not.toHaveBeenCalled();
  expect(await screen.findByLabelText('Reply from Finch')).toHaveTextContent('@Finch Which date is right?');
  expect(fieldText(field)).toBe('');
});

it('asks a bot without a project from a new session set to No project, before its first message', async () => {
  const [coordinator, finch] = directory.bots;
  const projectId = 'mainframe-no-project';
  const loose = [
    { ...coordinator!, id: 'assistant', projectId },
    { ...finch!, projectId },
  ];
  api.list.mockImplementation(async (_port, id) => ({ ...directory, bots: id === projectId ? loose : [coordinator!] }));
  mount(<Session />);
  const draft = await openDraft();
  act(() => patchDraftConfig(draft, { projectId: null }));
  await ask('Which date is right?');
  const homeChatId = aui().threads.item({ id: draft }).getState().remoteId;
  expect(api.consult.mock.calls).toEqual([
    [PORT, projectId, 'finch', expect.objectContaining({ homeChatId, question: 'Which date is right?' })],
  ]);
});

it('keeps the question and shows the worker’s reason for refusing it', async () => {
  const reason = 'An archived, temporary or moved session can’t ask a bot. Ask from another session in this project.';
  api.consult.mockRejectedValue(new ApiRequestError(reason, [], 409));
  mount(<Session />);
  await switchTo('ordinary');
  const field = await ask('Which date is right?');
  expect(await screen.findByRole('alert')).toHaveTextContent(reason);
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

it('still has the draft’s task and its note when the question fails after the session started', async () => {
  api.consult.mockRejectedValueOnce(new Error('offline'));
  mount(<Session />);
  const draft = await openDraft();
  const task = { title: 'Fix the coupon', prompt: 'Expired coupons still work.' };
  act(() => {
    patchDraftConfig(draft, { task });
    useDraftContent.getState().noteOn(draft, { on: 'task', id: taskId(task), name: task.title }, 'Only for guests');
  });
  const field = await ask('Worth doing?');
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t send your question');
  await act(async () => void pressKey(field, 'Enter'));
  await flush();
  const questions = api.consult.mock.calls.map(([, , , request]) => request.question);
  expect(questions).toEqual([
    `Worth doing?\n\n**Notes**\n\n- Task \`${task.title}\`: Only for guests\n\n${task.prompt}`,
    `> ${task.prompt}\n\nOnly for guests\n\nWorth doing?`,
  ]);
  expect(fieldText(field)).toBe('');
  expect(useDraftContent.getState().byThread[draft] ?? []).toEqual([]);
});
