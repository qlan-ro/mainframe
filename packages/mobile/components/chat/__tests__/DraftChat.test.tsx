import { act, render } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Composer } from '../Composer';
import { DraftChat } from '../DraftChat';

const draft = vi.hoisted(() => ({
  projectId: 'garden',
  config: { adapterId: 'codex' },
  clear: vi.fn(),
}));
const mocks = vi.hoisted(() => ({
  createChat: vi.fn(async (projectId: string, adapterId: string) => ({
    id: 'seedlings',
    projectId,
    adapterId,
  })),
  persistConfig: vi.fn(),
  send: vi.fn(),
  setParams: vi.fn(),
  onSend: undefined as ComponentProps<typeof Composer>['onSend'] | undefined,
}));

vi.mock('expo-router', () => ({ router: { setParams: mocks.setParams } }));
vi.mock('../../../lib/api', () => ({ createChat: mocks.createChat }));
vi.mock('../../../lib/send-draft-prompt', () => ({ sendDraftPrompt: mocks.send }));
vi.mock('../../../store/chats', () => ({ useChatsStore: { getState: () => ({ addChat: vi.fn() }) } }));
vi.mock('../../../store/projects', () => ({ useProjectsStore: () => undefined }));
vi.mock('../../../store/draft-session', () => ({
  DRAFT_CHAT_ID: 'new',
  useDraftSessionStore: Object.assign((select: (state: typeof draft) => unknown) => select(draft), {
    getState: () => draft,
  }),
}));
vi.mock('../composer/config-api', () => ({ persistDraftConfig: mocks.persistConfig }));
vi.mock('../ChatHeader', () => ({ ChatHeader: () => null }));
vi.mock('../Composer', () => ({
  Composer: ({ onSend }: ComponentProps<typeof Composer>) => {
    mocks.onSend = onSend;
    return null;
  },
}));

afterEach(() => {
  draft.projectId = 'garden';
  draft.config.adapterId = 'codex';
  vi.clearAllMocks();
});

it('retries a failed first prompt on the created chat and adopts it after acceptance', async () => {
  mocks.send.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce(undefined);
  render(<DraftChat />);

  await act(async () => {
    await expect(mocks.onSend?.('Label the seedlings', [])).rejects.toThrow('Offline');
  });
  expect(mocks.setParams).not.toHaveBeenCalled();
  expect(draft.clear).not.toHaveBeenCalled();

  await act(async () => {
    await mocks.onSend?.('Label the seedlings', []);
  });
  expect(mocks.createChat).toHaveBeenCalledExactlyOnceWith('garden', 'codex');
  expect(mocks.send).toHaveBeenLastCalledWith(
    { id: 'seedlings', projectId: 'garden', adapterId: 'codex' },
    'Label the seedlings',
    [],
    undefined,
  );
  expect(mocks.setParams).toHaveBeenCalledExactlyOnceWith({ chatId: 'seedlings' });
  expect(draft.clear).toHaveBeenCalledOnce();
});

it.each([
  { projectId: 'orchard', adapterId: 'codex' },
  { projectId: 'garden', adapterId: 'claude' },
])('creates a new chat when the retry targets $projectId / $adapterId', async ({ projectId, adapterId }) => {
  mocks.send.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce(undefined);
  render(<DraftChat />);

  await expect(mocks.onSend?.('Label the seedlings', [])).rejects.toThrow('Offline');
  draft.projectId = projectId;
  draft.config.adapterId = adapterId;
  mocks.createChat.mockResolvedValueOnce({ id: 'retry', projectId, adapterId });

  await act(async () => {
    await mocks.onSend?.('Label the seedlings', []);
  });
  expect(mocks.createChat).toHaveBeenNthCalledWith(2, projectId, adapterId);
  expect(mocks.persistConfig).toHaveBeenLastCalledWith('retry', { adapterId });
  expect(mocks.setParams).toHaveBeenLastCalledWith({ chatId: 'retry' });
});
