import { act, fireEvent, render, screen } from '@testing-library/react';
import { useEffect, type ComponentProps } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { createHarness } from '@qlan-ro/mainframe-client-core/test/voice-fakes';
import { agent, answerCallsWith, FakeSocket, FakeWorker, state } from '../../../lib/voice/__tests__/fake-worker';
import { UnconfirmedSend } from '../../../lib/unconfirmed-send';
import type { ComposerDraft } from '../../../store/composer-drafts';
import type { Composer } from '../Composer';

const phone = vi.hoisted(() => ({
  far: {} as never,
  created: vi.fn(),
  configured: vi.fn(),
  shown: vi.fn(),
  ordinary: vi.fn(),
  found: {} as object,
}));
const far = () => phone.far as ReturnType<typeof createHarness>;

vi.mock('expo-router', () => ({
  router: { setParams: phone.shown },
  useFocusEffect: (effect: () => () => void) => useEffect(effect, [effect]),
}));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('react-native-reanimated', () => ({ default: {} }));
vi.mock('../../ui/spin', () => ({ Spin: () => null }));
vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ getItemAsync: async () => 'pairing' }));
vi.mock('expo/fetch', () => ({}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => {} },
}));
vi.mock('../../../lib/acp-session', async (original) => ({
  ...(await original<typeof import('../../../lib/acp-session')>()),
  createSession: phone.created,
  findSession: async (id: string) => ({ id, adapterId: 'codex', worktreePath: '/garden', ...phone.found }),
}));
vi.mock('../../../lib/worker-projects', async (original) => ({
  ...(await original<typeof import('../../../lib/worker-projects')>()),
  readChatOn: async (_server: unknown, id: string) => ({ id, adapterId: 'codex', worktreePath: '/garden' }),
}));
vi.mock('../composer/config-api', () => ({ persistDraftConfig: phone.configured }));
vi.mock('../../../lib/send-draft-prompt', () => ({ sendDraftPrompt: phone.ordinary }));
vi.mock('../../../lib/voice/voice-api', () => ({
  createPhoneVoiceApi: () => ({
    status: () => far().api.status(),
    startLive: () => far().api.startLive(),
    endLive: (id: string) => far().api.endLive(id),
  }),
}));
vi.mock('../../../lib/voice/voice-platform', () => {
  const none = () => () => {};
  const signals = { onInterruption: none, onRoute: none, onAway: none, holdBackground() {}, releaseBackground() {} };
  return {
    clock: { now: () => 0, schedule: none },
    media: { connect: (events: never) => far().media.connect(events) },
    speech: { read: async () => {}, stop() {} },
    phoneSignals: async () => signals,
  };
});
vi.mock('../ChatHeader', () => ({ ChatHeader: () => null }));
vi.mock('../Composer', () => ({
  Composer: ({ draftKey, onSend, voice }: ComponentProps<typeof Composer>) => {
    const send = async (draft: ComposerDraft) => {
      startSend(draftKey, draft, draft.text);
      await Promise.resolve(onSend(draft.text, draft.images)).then(
        () => finishSend(draftKey),
        () => failSend(draftKey),
      );
    };
    const photo = { uri: 'fern', base64: 'QQ==', mediaType: 'image/png', name: 'fern.png' };
    return (
      <>
        {voice?.panel}
        {voice?.button}
        <button onClick={() => void send({ text: 'Name this plant', images: [photo] })}>Send photo</button>
        <button onClick={() => void send(useComposerDrafts.getState().drafts[draftKey]!)}>Send typed</button>
      </>
    );
  },
}));

const { DraftChat } = await import('../DraftChat');
const { useVoiceUi, voiceEngine } = await import('../../../lib/voice/voice-session');
const { useVoicePrefs } = await import('../../../lib/voice/voice-prefs');
const { composerDraftKey, failSend, finishSend, startSend, updateDraft, useComposerDrafts } =
  await import('../../../store/composer-drafts');
const { useDraftSessionStore } = await import('../../../store/draft-session');
const { useProjectsStore } = await import('../../../store/projects');
const { useProviderSettingsStore } = await import('../../../store/provider-settings');
const { useServersStore } = await import('../../../store/servers');

const draftKey = composerDraftKey('studio', 'new', 'garden');
const chatKey = composerDraftKey('studio', 'seedlings');
const written = (key: string) => useComposerDrafts.getState().drafts[key]?.text;
const pass = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 30)));
const heard = () => far().media.live.contents('commentary');

let worker: FakeWorker;
beforeEach(async () => {
  await voiceEngine.end();
  vi.clearAllMocks();
  vi.stubGlobal('WebSocket', FakeSocket);
  worker = new FakeWorker('seedlings');
  answerCallsWith(worker);
  phone.far = createHarness() as never;
  phone.found = {};
  phone.ordinary.mockReset();
  phone.created.mockImplementation(async (_server, projectId, adapterId) => ({
    id: 'seedlings',
    projectId,
    adapterId,
    worktreePath: '/garden',
  }));
  useVoicePrefs.setState({ agreed: true });
  useProjectsStore.setState({ projects: [] });
  useServersStore.setState({
    servers: [{ id: 'studio', label: 'Studio', host: 'studio.example', pairedAt: 0 }],
    activeId: 'studio',
  });
  useDraftSessionStore.setState({ projectId: 'garden', config: { adapterId: 'codex', model: 'big' } as Partial<Chat> });
  useComposerDrafts.setState(useComposerDrafts.getInitialState(), true);
  useDraftSessionStore.setState({ sessions: {} });
  updateDraft(draftKey, () => ({ text: 'Half a thought', images: [] }));
});

/** Turns voice on, after a tap on `first` if one is given. */
async function talk(first?: string) {
  const view = render(<DraftChat />);
  if (first) fireEvent.click(screen.getByText(first));
  await pass();
  await act(async () => fireEvent.click(screen.getByTestId('composer-voice')));
  await pass();
  return view;
}
/** What the voice hands over goes the same way as typed words. */
const say = async (text: string) => {
  act(() => void voiceEngine.sendDraft(text));
  await pass();
};

it('creates the session with the first spoken prompt, and moves there with voice and the typed text', async () => {
  useProviderSettingsStore.setState({ settings: { codex: { defaultMode: 'yolo' } } });
  await talk();
  expect(screen.getByTestId('voice-state')).toHaveTextContent('Listening');
  expect(phone.created).not.toHaveBeenCalled();

  await say('Label the seedlings');
  expect(phone.created).toHaveBeenCalledExactlyOnceWith('studio', 'garden', 'codex', expect.any(Function));
  expect(phone.configured.mock.calls[0]![1]).toMatchObject({ model: 'big', permissionMode: 'yolo', planMode: false });
  expect(worker.prompts).toMatchObject([{ sessionId: 'seedlings', prompt: [{ text: 'Label the seedlings' }] }]);
  expect(phone.shown).toHaveBeenCalledExactlyOnceWith({ chatId: 'seedlings' });
  expect([written(draftKey), written(chatKey)]).toEqual([undefined, 'Half a thought']);
  expect(voiceEngine.getSnapshot().targetId).toBe('seedlings');
  expect(useVoiceUi.getState().subject?.id).toBe('seedlings');

  act(() => worker.emit(agent('a1', 'Labelled.'), state('idle')));
  expect(heard()).toEqual(['Labelled.']);
  await say('Now water them');
  expect(phone.created).toHaveBeenCalledOnce();
  expect(worker.prompts).toHaveLength(2);
});

it('leaves the text where it is when the screen was left before the spoken prompt was in', async () => {
  const opened = Promise.withResolvers<void>();
  const create = phone.created.getMockImplementation()!;
  phone.created.mockImplementation(async (...args) => {
    await opened.promise;
    return create(...args);
  });
  const view = await talk();
  await say('Label the seedlings');
  view.unmount();
  updateDraft(draftKey, () => ({ text: 'For another session', images: [] }));
  opened.resolve();
  await pass();
  expect(worker.prompts).toHaveLength(1);
  expect([written(draftKey), written(chatKey)]).toEqual(['For another session', undefined]);
});

it.each<[string, () => void]>([
  ['the person ends it', () => {}],
  ['there is no key', () => (far().api.hasKey = false)],
  ['the worker cannot be reached', () => (far().api.status = () => Promise.reject(new Error('offline')))],
])('leaves no session behind and keeps the draft when %s', async (_, arrange) => {
  arrange();
  await talk();
  await act(async () => fireEvent.click(screen.getByTestId('voice-end')));
  expect(screen.queryByTestId('voice-panel')).toBeNull();
  expect(phone.created).not.toHaveBeenCalled();
  expect(written(draftKey)).toBe('Half a thought');
  expect(useDraftSessionStore.getState()).toMatchObject({ projectId: 'garden', config: { model: 'big' } });
});

it('ends voice when the screen is left before anything was said', async () => {
  const view = await talk();
  view.unmount();
  await pass();
  expect(voiceEngine.getSnapshot().phase).toBe('off');
  expect(far().media.live.closed).toBe(true);
});

it('does not start voice after all when the screen is left while it starts', async () => {
  const view = render(<DraftChat />);
  fireEvent.click(screen.getByTestId('composer-voice'));
  view.unmount();
  await pass();
  expect(voiceEngine.getSnapshot().phase).toBe('off');
  expect(far().media.connections).toEqual([]);
});

it('puts the words in the draft when the session cannot be created, and tries again with the next ones', async () => {
  phone.created.mockRejectedValueOnce(new Error('offline'));
  await talk();
  await say('Label the seedlings');
  expect(written(draftKey)).toBe('Half a thought\n\nLabel the seedlings');
  expect(phone.shown).not.toHaveBeenCalled();
  await say('Try again');
  expect(worker.prompts).toMatchObject([{ prompt: [{ text: 'Try again' }] }]);
  expect(phone.shown).toHaveBeenCalledOnce();
});

it('takes voice along with a first message that has a photo, and reads its answer', async () => {
  phone.ordinary.mockImplementation(async (_server, _guard, _chat, text) => {
    await new Promise((resolve) => setTimeout(resolve, 10));
    worker.typed(text);
  });
  await talk();
  fireEvent.click(screen.getByText('Send photo'));
  await pass();
  expect(phone.created).toHaveBeenCalledOnce();
  expect(worker.prompts).toEqual([]);
  expect(phone.shown).toHaveBeenCalledExactlyOnceWith({ chatId: 'seedlings' });
  act(() => worker.emit(agent('a1', 'A fern.'), state('idle')));
  expect(heard()).toEqual(['A fern.']);
});

it('leaves the text of a new session opened while a photo still goes to the last one', async () => {
  const taken = Promise.withResolvers<void>();
  phone.ordinary.mockImplementation(async (_server, _guard, _chat, text) => {
    worker.typed(text);
    await taken.promise;
  });
  const view = await talk();
  fireEvent.click(screen.getByText('Send photo'));
  await pass();
  await say('Water them too');
  expect(phone.shown).toHaveBeenCalledOnce();
  view.unmount();
  updateDraft(draftKey, () => ({ text: 'For another session', images: [] }));
  useDraftSessionStore.getState().init('orchard', 'codex');
  taken.resolve();
  await pass();
  expect([written(draftKey), written(chatKey)]).toEqual(['For another session', 'Half a thought']);
});

it.each([
  { name: 'unchanged, past voice and under its key', edit: undefined, aloud: [] },
  { name: 'edited, through voice', edit: 'A whole thought', aloud: ['A whole thought'] },
])('sends an unanswered first message again while voice is on: $name', async ({ edit, aloud }) => {
  phone.ordinary.mockRejectedValueOnce(new UnconfirmedSend());
  await talk('Send typed');
  if (edit) updateDraft(draftKey, () => ({ text: edit, images: [] }));
  phone.ordinary.mockImplementation(async (_server, _guard, _chat, text) => void worker.typed(text));
  fireEvent.click(screen.getByText('Send typed'));
  await pass();
  expect(worker.prompts.map(({ prompt }) => (prompt as { text: string }[])[0]!.text)).toEqual(aloud);
  expect(phone.ordinary).toHaveBeenCalledTimes(edit ? 1 : 2);
  expect(new Set(phone.ordinary.mock.calls.map((call) => call[5].key)).size).toBe(1);
  act(() => worker.emit(agent('a1', 'Noted.'), state('idle')));
  expect(heard()).toEqual(['Noted.']);
});

it('keeps the session of a first photo that loses its answer after voice opened the chat', async () => {
  const lost = Promise.withResolvers<void>();
  phone.ordinary.mockReturnValueOnce(lost.promise);
  const view = await talk();
  fireEvent.click(screen.getByText('Send photo'));
  await pass();
  await say('Water them too');
  expect(phone.shown).toHaveBeenCalledOnce();
  view.unmount();
  lost.reject(new UnconfirmedSend());
  await pass();
  expect(useDraftSessionStore.getState().sessions[draftKey]?.chatId).toBe('seedlings');
  expect(useComposerDrafts.getState().sentAs[draftKey]?.key).toBe(phone.ordinary.mock.calls[0]![5].key);
});

it('sends a photo to the session of a spoken first message whose answer was lost', async () => {
  await talk();
  worker.busy = true;
  await say('Label the seedlings');
  await act(async () => worker.hangUp());
  await pass();
  expect(worker.prompts).toHaveLength(1);
  expect(phone.shown).not.toHaveBeenCalled();
  phone.found = { title: 'Label the seedlings' };
  fireEvent.click(screen.getByText('Send photo'));
  await pass();
  expect(phone.ordinary).toHaveBeenCalledOnce();
  expect(phone.created).toHaveBeenCalledOnce();
});
