// @vitest-environment jsdom
/**
 * useTuningSetters: a live chat's settings go to its ACP session, a model picked with an effort is
 * one change, and a provider move before the first message stays on REST.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { DraftCfg } from '@/features/sessions/runtime/draft-config';
import { CHAT_ID, PORT, makeChat, makeController } from '@/features/chat/controller/__tests__/acp-test-kit';

const { chats, session, patchDraftConfig, toast } = vi.hoisted(() => ({
  chats: {
    setChatConfig: vi.fn(),
    getChat: vi.fn(),
    getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
    resumeChat: vi.fn().mockResolvedValue(undefined),
  },
  session: { setSessionOption: vi.fn(), applySetupConfig: vi.fn() },
  patchDraftConfig: vi.fn(),
  toast: { error: vi.fn() },
}));

vi.mock('@/lib/api/chats', () => chats);
vi.mock('@/lib/daemon/acp-session-config', () => session);
vi.mock('@/lib/toast', () => ({ mfToast: toast }));
vi.mock('@/features/sessions/runtime/draft-config', () => ({ patchDraftConfig, getDraftConfig: () => ({}) }));
vi.mock('@/features/sessions/new-thread/unplaced-draft', () => ({ chooseUnplaced: vi.fn() }));
vi.mock('@/features/sessions/new-thread/initialize-draft', () => ({ reinitializeDraftAdapter: vi.fn() }));

import { useTuningSetters, type TuningSetterContext } from '../use-tuning-setters';

const DRAFT_ID = '__LOCALID_setters';
const refused = Object.assign(new Error('not offered'), { code: -32602 });

/** The real controller behind the composer, showing `sonnet` until a pick lands. */
function liveController() {
  const { ctrl, ws } = makeController();
  ctrl.subscribeLive();
  ws.pushEvent({ type: 'chat.updated', chat: makeChat({ model: 'sonnet' }) });
  return ctrl;
}

function renderSetters({ draft = false, ctrl = liveController() } = {}) {
  const ctx: TuningSetterContext = {
    adapters: [],
    port: PORT,
    liveChat: draft ? null : makeChat({ model: 'sonnet' }),
    draftId: draft ? DRAFT_ID : null,
    draft: draft ? ({ projectId: 'p1', adapterId: 'claude' } as DraftCfg) : null,
    guard: (_request, apply) => (apply(), true),
    reconcileModelResponse: (chatId, request, onAccepted) => ctrl.reconcileModelResponse(chatId, request, onAccepted),
  };
  return { setters: renderHook(() => useTuningSetters(ctx)).result, ctrl };
}

/** The chat as the daemon holds it, read again after a model write. */
const daemon = { model: 'sonnet' };
const sent = () => session.setSessionOption.mock.calls.map(([, , configId, value]) => [configId, value]);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  chats.setChatConfig.mockResolvedValue(undefined);
  daemon.model = 'sonnet';
  chats.getChat.mockImplementation(async () => makeChat({ model: daemon.model }));
  session.setSessionOption.mockResolvedValue([]);
  session.applySetupConfig.mockResolvedValue(undefined);
});

it.each([
  [
    'both go, model first',
    null,
    [
      ['model', 'opus'],
      ['effort', 'low'],
    ],
    'opus',
    null,
  ],
  ['a refused model sends no effort', 'model', [['model', 'opus']], 'sonnet', 'Couldn’t switch the model'],
  [
    'a refused effort says the model changed without it',
    'effort',
    [
      ['model', 'opus'],
      ['effort', 'low'],
    ],
    'opus',
    'Model changed, but not its effort',
  ],
])('setModel with an effort is one change over ACP: %s', async (_name, refuse, calls, shown, toastTitle) => {
  session.setSessionOption.mockImplementation(async (_a, _c, configId, value) => {
    if (configId === refuse) throw refused;
    if (configId === 'model') daemon.model = String(value);
    return [];
  });
  const settled = vi.fn();
  const { setters, ctrl } = renderSetters();
  act(() => setters.current.setModel('opus', { effort: 'low', onSettled: settled }));
  await waitFor(() => expect(settled).toHaveBeenCalledOnce());

  expect(sent()).toEqual(calls);
  expect(session.setSessionOption.mock.calls.every(([adapterId, id]) => adapterId === 'claude' && id === CHAT_ID)).toBe(
    true,
  );
  expect(ctrl.getState().chatConfig?.model).toBe(shown);
  expect(chats.setChatConfig).not.toHaveBeenCalled();
  if (toastTitle) expect(toast.error).toHaveBeenCalledExactlyOnceWith(toastTitle, expect.anything());
  else expect(toast.error).not.toHaveBeenCalled();
});

it('a model the session took sends its effort even when the chat fails to refresh', async () => {
  chats.getChat.mockRejectedValue(new Error('daemon unreachable'));
  const settled = vi.fn();
  const { setters, ctrl } = renderSetters();
  act(() => setters.current.setModel('opus', { effort: 'low', onSettled: settled }));
  await waitFor(() => expect(settled).toHaveBeenCalledOnce());

  expect(sent()).toEqual([
    ['model', 'opus'],
    ['effort', 'low'],
  ]);
  expect(ctrl.getState().chatConfig?.model).toBe('sonnet');
  expect(toast.error).toHaveBeenCalledExactlyOnceWith('Model changed, but the session did not refresh', {
    description: 'daemon unreachable',
  });
});

it.each([
  ['the effort follows once the provider is in', undefined, [[PORT, 'codex', CHAT_ID, [['effort', 'low']]]]],
  ['a refused move sends no effort', new Error('busy'), []],
])('setAdapter before the first message moves on REST: %s', async (_name, moveErr, setups) => {
  if (moveErr) chats.setChatConfig.mockRejectedValue(moveErr);
  const { setters } = renderSetters();
  await act(() => setters.current.setAdapter('codex', 'gpt-6-astra', 'low'));
  expect(chats.setChatConfig).toHaveBeenCalledExactlyOnceWith(PORT, CHAT_ID, {
    adapterId: 'codex',
    model: 'gpt-6-astra',
  });
  expect(session.applySetupConfig.mock.calls).toEqual(setups);
  expect(session.setSessionOption).not.toHaveBeenCalled();
});

it.each([
  ['a draft patches its config', true],
  ['a live chat asks its session for the provider default', false],
])('setEffort(null) gives the chat’s choice up: %s', async (_name, draft) => {
  const { setters } = renderSetters({ draft });
  act(() => setters.current.setEffort(null));
  if (draft) return expect(patchDraftConfig).toHaveBeenCalledExactlyOnceWith(DRAFT_ID, { effort: null });
  expect(sent()).toEqual([['effort', 'default']]);
  expect(toast.error).not.toHaveBeenCalled();
});

type Setters = ReturnType<typeof useTuningSetters>;

it.each<[string, (setters: Setters) => void, string]>([
  ['permission mode', (s) => s.setPermissionMode('default'), 'Couldn’t change the permission mode'],
  ['effort', (s) => s.setEffort('low'), 'Couldn’t change the effort'],
  ['return to the default effort', (s) => s.setEffort(null), 'Couldn’t return to the default effort'],
  ['feature', (s) => s.setFeature('fast', true), 'Couldn’t change Fast mode'],
])('a refused %s says so, with the session’s reason', async (_what, change, title) => {
  session.setSessionOption.mockRejectedValue(refused);
  const { setters } = renderSetters();
  act(() => change(setters.current));
  await waitFor(() => expect(toast.error).toHaveBeenCalledExactlyOnceWith(title, { description: 'not offered' }));
});
