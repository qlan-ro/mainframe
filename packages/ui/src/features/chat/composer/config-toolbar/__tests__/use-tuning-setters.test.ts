// @vitest-environment jsdom
/** useTuningSetters: a model picked with an effort is one change, and giving an effort up sends null. */
import { beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { DraftCfg } from '@/features/sessions/runtime/draft-config';

const { chats, patchDraftConfig, toast } = vi.hoisted(() => ({
  chats: { setChatTuning: vi.fn(), setChatConfig: vi.fn() },
  patchDraftConfig: vi.fn(),
  toast: { error: vi.fn() },
}));

vi.mock('@/lib/api/chats', () => chats);
vi.mock('@/lib/toast', () => ({ mfToast: toast }));
vi.mock('@/features/sessions/runtime/draft-config', () => ({ patchDraftConfig }));
vi.mock('@/features/sessions/new-thread/initialize-draft', () => ({ reinitializeDraftAdapter: vi.fn() }));

import { useTuningSetters, type TuningSetterContext } from '../use-tuning-setters';

const PORT = 9988;
const CHAT_ID = 'chat-setters';
const DRAFT_ID = '__LOCALID_setters';

function renderSetters(draft = false) {
  const ctx: TuningSetterContext = {
    adapters: [],
    port: PORT,
    patchChatId: CHAT_ID,
    draftId: draft ? DRAFT_ID : null,
    draft: draft ? ({ projectId: 'p1', adapterId: 'claude' } as DraftCfg) : null,
    guard: (_request, apply) => (apply(), true),
  };
  return renderHook(() => useTuningSetters(ctx)).result;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  chats.setChatConfig.mockResolvedValue(undefined);
  chats.setChatTuning.mockResolvedValue(undefined);
});

it('setAdapter with a model and an effort sends the effort only once the provider is in', async () => {
  const setters = renderSetters();
  await act(() => setters.current.setAdapter('codex', 'gpt-6-astra', 'low'));
  expect(chats.setChatConfig).toHaveBeenCalledExactlyOnceWith(PORT, CHAT_ID, {
    adapterId: 'codex',
    model: 'gpt-6-astra',
  });
  expect(chats.setChatTuning).toHaveBeenCalledExactlyOnceWith(PORT, CHAT_ID, { effort: 'low' });
});

it.each([
  ['both go, model first', undefined, undefined, [{ effort: 'low' }], null],
  ['a refused model sends no effort', new Error('no'), undefined, [], 'Could not switch model'],
  [
    'a refused effort says the model changed without it',
    undefined,
    new Error('no'),
    [{ effort: 'low' }],
    'Model changed, but not its effort',
  ],
])('setModel with an effort is one change: %s', async (_name, modelErr, effortErr, tunings, toastTitle) => {
  if (modelErr) chats.setChatConfig.mockRejectedValue(modelErr);
  if (effortErr) chats.setChatTuning.mockRejectedValue(effortErr);
  const settled = vi.fn();
  const setters = renderSetters();
  act(() => setters.current.setModel('opus', { effort: 'low', onSettled: settled }));
  await waitFor(() => expect(settled).toHaveBeenCalledOnce());
  expect(chats.setChatConfig).toHaveBeenCalledExactlyOnceWith(PORT, CHAT_ID, { model: 'opus' });
  expect(chats.setChatTuning.mock.calls.map((call) => call[2])).toEqual(tunings);
  if (toastTitle) expect(toast.error).toHaveBeenCalledWith(toastTitle, expect.anything());
  else expect(toast.error).not.toHaveBeenCalled();
});

it.each([
  ['the daemon', false],
  ['a draft', true],
])('setEffort(null) gives the chat’s choice up on %s', (_where, draft) => {
  const setters = renderSetters(draft);
  act(() => setters.current.setEffort(null));
  if (draft) expect(patchDraftConfig).toHaveBeenCalledExactlyOnceWith(DRAFT_ID, { effort: null });
  else expect(chats.setChatTuning).toHaveBeenCalledExactlyOnceWith(PORT, CHAT_ID, { effort: null });
});
