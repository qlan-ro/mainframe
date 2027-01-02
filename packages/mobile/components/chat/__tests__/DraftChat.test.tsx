import { act, render } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Composer } from '../Composer';
import {
  composerDraftKey,
  failSend,
  finishSend,
  startSend,
  updateDraft,
  useComposerDrafts,
} from '../../../store/composer-drafts';
import { useDraftSessionStore } from '../../../store/draft-session';
import { useServersStore } from '../../../store/servers';
import { DraftChat } from '../DraftChat';

const draft = vi.hoisted(() => ({
  projectId: 'garden',
  config: { adapterId: 'codex' },
  clear: vi.fn(),
  sessions: {} as Record<string, object>,
  keepSession: (key: string, session: object) => void (draft.sessions[key] = session),
  forget: (key: string) => void delete draft.sessions[key],
}));
const setActiveServer = (activeId: string) => useServersStore.setState({ activeId });
const mocks = vi.hoisted(() => ({
  addChat: vi.fn(),
  createSession: vi.fn(async (_serverId: string, projectId: string, adapterId: string) => ({
    id: 'seedlings',
    projectId,
    adapterId,
  })),
  persistConfig: vi.fn(),
  send: vi.fn(),
  setParams: vi.fn(),
  keys: 0,
  onSend: undefined as ComponentProps<typeof Composer>['onSend'] | undefined,
}));
/** The idempotency key each prompt went out under. */
const sentKeys = () => mocks.send.mock.calls.map((call) => call[5].key);

vi.mock('../../ui/spin', () => ({ Spin: () => null }));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('../../../hooks/useProjectBots', () => ({ useProjectBots: () => undefined }));
vi.mock('../composer/ComposerNotes', () => ({ ComposerNotes: () => null }));
vi.mock('expo-router', () => ({ router: { setParams: mocks.setParams } }));
vi.mock('../../../lib/acp-session', () => ({
  createSession: mocks.createSession,
  findSession: async (id: string) => ({ id, projectId: draft.projectId, adapterId: draft.config.adapterId }),
}));
vi.mock('../../../lib/send-draft-prompt', () => ({ sendDraftPrompt: mocks.send }));
vi.mock('../../../store/chats', () => ({ useChatsStore: { getState: () => ({ addChat: mocks.addChat }) } }));
vi.mock('expo-crypto', () => ({ randomUUID: () => `key-${++mocks.keys}` }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn(() => null), setItem: vi.fn() },
}));
vi.mock('../../../lib/token-store', () => ({ clearToken: vi.fn() }));
vi.mock('../../../store/projects', () => ({ useProjectsStore: () => undefined }));
vi.mock('../../../store/draft-session', () => ({
  DRAFT_CHAT_ID: 'new',
  useDraftSessionStore: Object.assign((select: (state: typeof draft) => unknown) => select(draft), {
    getState: () => ({
      ...draft,
      init: (projectId: string, adapterId: string) => {
        draft.projectId = projectId;
        draft.config = { adapterId };
      },
    }),
  }),
}));
vi.mock('../composer/config-api', () => ({ persistDraftConfig: mocks.persistConfig }));
vi.mock('../../../lib/switch-server', () => ({ refreshSettings: () => {} }));
vi.mock('../ChatHeader', () => ({ ChatHeader: () => null }));
vi.mock('../../voice/useNewSessionVoice', () => ({
  useNewSessionVoice: () => ({ send: () => false, around: (_text: string, send: () => unknown) => send() }),
}));
vi.mock('../Composer', () => ({
  // Keeps the draft's send as the real one does.
  Composer: ({ draftKey, onSend }: ComponentProps<typeof Composer>) => {
    mocks.onSend = async (text, images) => {
      startSend(draftKey, { text, images }, text);
      try {
        await onSend(text, images);
        finishSend(draftKey);
      } catch (error) {
        failSend(draftKey);
        throw error;
      }
    };
    return null;
  },
}));

beforeEach(() => {
  setActiveServer('original');
  draft.sessions = {};
  useComposerDrafts.setState(useComposerDrafts.getInitialState(), true);
});

afterEach(() => {
  draft.projectId = 'garden';
  draft.config.adapterId = 'codex';
  vi.clearAllMocks();
});

it('retries a failed first prompt on the created chat and adopts it after acceptance', async () => {
  mocks.send
    .mockImplementationOnce(async (...args) => {
      args[5].onUploaded(['att-1']);
      throw new Error('Offline');
    })
    .mockResolvedValueOnce(undefined);
  render(<DraftChat />);

  await act(async () => {
    await expect(mocks.onSend?.('Label the seedlings', [])).rejects.toThrow('Offline');
  });
  expect(mocks.setParams).not.toHaveBeenCalled();
  expect(draft.clear).not.toHaveBeenCalled();

  await act(async () => {
    await mocks.onSend?.('Label the seedlings', []);
  });
  expect(mocks.createSession).toHaveBeenCalledExactlyOnceWith('original', 'garden', 'codex', expect.any(Function));
  expect(mocks.send).toHaveBeenLastCalledWith(
    'original',
    expect.any(Function),
    { id: 'seedlings', projectId: 'garden', adapterId: 'codex' },
    'Label the seedlings',
    [],
    expect.objectContaining({ key: expect.any(String) }),
  );
  expect(new Set(sentKeys()).size).toBe(1);
  // Its uploads too.
  expect(mocks.send.mock.calls[1]![5].attachmentIds).toEqual(['att-1']);
  expect(mocks.setParams).toHaveBeenCalledExactlyOnceWith({ chatId: 'seedlings' });
  expect(draft.clear).toHaveBeenCalledOnce();
});

it('reuses the created chat when a failed draft is left, reopened and sent again', async () => {
  mocks.send.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce(undefined);
  const first = render(<DraftChat />);
  await expect(mocks.onSend?.('Label the seedlings', [])).rejects.toThrow('Offline');
  first.unmount();

  render(<DraftChat />);
  await act(async () => {
    await mocks.onSend?.('Label the seedlings', []);
  });
  expect(mocks.createSession).toHaveBeenCalledOnce();
  expect(new Set(sentKeys()).size).toBe(1);
});

it('stays where the person went when the first message is answered after they left', async () => {
  let answer!: () => void;
  mocks.send.mockImplementationOnce(() => new Promise<void>((resolve) => (answer = resolve)));
  const view = render(<DraftChat />);
  const sent = mocks.onSend?.('Label the seedlings', []);
  await vi.waitFor(() => expect(mocks.send).toHaveBeenCalled());
  view.unmount();
  answer();
  await sent;
  expect(mocks.addChat).toHaveBeenCalled();
  expect(mocks.setParams).not.toHaveBeenCalled();
});

it.each([
  { name: 'while the chat starts', leave: false, chat: 'And water them', fresh: undefined },
  { name: 'and left', leave: true, chat: undefined, fresh: 'And water them' },
])('moves only what was written on into the new chat: $name', async ({ leave, chat, fresh }) => {
  let started!: () => void;
  mocks.send.mockImplementationOnce(() => new Promise<void>((resolve) => (started = resolve)));
  const key = composerDraftKey('original', 'new', 'garden');
  const write = (text: string) => updateDraft(key, (now) => ({ ...now, text }));
  const view = render(<DraftChat />);
  write('Label the seedlings');
  const sent = mocks.onSend?.('Label the seedlings', []);
  await vi.waitFor(() => expect(mocks.send).toHaveBeenCalled());
  write('Label the seedlings\n\nAnd water them');
  if (leave) view.unmount();
  await act(async () => {
    started();
    await sent;
  });
  const { drafts } = useComposerDrafts.getState();
  expect(drafts[composerDraftKey('original', 'seedlings')]?.text).toBe(chat);
  expect(drafts[key]?.text).toBe(fresh);
});

it('sends a changed message, or the next one, under a new key', async () => {
  mocks.send.mockRejectedValueOnce(new Error('Offline')).mockResolvedValue(undefined);
  render(<DraftChat />);

  await expect(mocks.onSend?.('Label the seedlings', [])).rejects.toThrow('Offline');
  await act(async () => {
    await mocks.onSend?.('Label the seedlings by row', []);
    await mocks.onSend?.('Label the seedlings by row', []);
  });

  expect(new Set(sentKeys()).size).toBe(3);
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
  mocks.createSession.mockResolvedValueOnce({ id: 'retry', projectId, adapterId });

  await act(async () => {
    await mocks.onSend?.('Label the seedlings', []);
  });
  expect(mocks.createSession).toHaveBeenNthCalledWith(2, 'original', projectId, adapterId, expect.any(Function));
  expect(mocks.persistConfig).toHaveBeenLastCalledWith(
    { id: 'retry', projectId, adapterId },
    { adapterId, permissionMode: 'default', planMode: false },
    expect.any(Function),
  );
  expect(mocks.setParams).toHaveBeenLastCalledWith({ chatId: 'retry' });
});

it.each(['create', 'config', 'prompt'])('preserves the draft when the server changes during %s', async (phase) => {
  const changeServer = () => {
    setActiveServer('replacement');
  };
  if (phase === 'create') {
    mocks.createSession.mockImplementationOnce(async (_serverId, projectId, adapterId) => {
      changeServer();
      return { id: 'seedlings', projectId, adapterId };
    });
  }
  if (phase === 'config') mocks.persistConfig.mockImplementationOnce(async () => changeServer());
  if (phase === 'prompt') mocks.send.mockImplementationOnce(async () => changeServer());
  render(<DraftChat />);

  const error = await Promise.resolve(mocks.onSend?.('Label the seedlings', [])).catch((failure: unknown) => failure);

  expect(draft.clear).not.toHaveBeenCalled();
  expect(mocks.setParams).not.toHaveBeenCalled();
  if (phase === 'create') {
    expect(mocks.addChat).not.toHaveBeenCalled();
    expect(mocks.persistConfig).not.toHaveBeenCalled();
  }
  if (phase !== 'prompt') expect(mocks.send).not.toHaveBeenCalled();
  expect(error).toEqual(phase === 'prompt' ? undefined : new Error('Active server changed'));

  mocks.createSession.mockResolvedValueOnce({ id: 'replacement-chat', projectId: 'garden', adapterId: 'codex' });
  await mocks.onSend?.('Label the seedlings', []);
  expect(mocks.createSession).toHaveBeenCalledTimes(2);
  expect(mocks.setParams).toHaveBeenCalledExactlyOnceWith({ chatId: 'replacement-chat' });
});

it('preserves a new draft opened after switching away and back during the first prompt', async () => {
  let finishPrompt!: () => void;
  let promptStarted!: () => void;
  const pendingPrompt = new Promise<void>((resolve) => {
    finishPrompt = resolve;
  });
  const started = new Promise<void>((resolve) => {
    promptStarted = resolve;
  });
  mocks.send.mockImplementationOnce(() => {
    promptStarted();
    return pendingPrompt;
  });
  const view = render(<DraftChat />);
  const result = mocks.onSend?.('Label the seedlings', []);
  const failure = Promise.resolve(result).catch((error: unknown) => error);
  await started;

  setActiveServer('replacement');
  setActiveServer('original');
  useDraftSessionStore.getState().init('garden', 'codex');
  view.rerender(<DraftChat />);
  finishPrompt();

  const error = await failure;
  expect(draft.clear).not.toHaveBeenCalled();
  expect(mocks.setParams).not.toHaveBeenCalled();
  // It went in: only the navigation stops.
  expect(error).toBeUndefined();
  expect(useDraftSessionStore.getState().projectId).toBe('garden');

  await mocks.onSend?.('Start the new draft', []);
  expect(mocks.createSession).toHaveBeenCalledTimes(2);
  expect(new Set(sentKeys()).size).toBe(2);
});
