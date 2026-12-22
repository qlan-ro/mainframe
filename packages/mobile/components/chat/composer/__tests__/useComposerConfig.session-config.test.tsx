/** A live chat's native controls follow the settings its session lists in the embedded page. */
import { beforeEach, expect, it } from 'vitest';
import { chat, mockedSetChatOption } from './composer-config-rig';
import { act, renderHook } from '@testing-library/react';
import type { SessionConfigOption } from '@qlan-ro/mainframe-types';
import { useAdaptersStore, type ComposerAdapter } from '../../../../store/adapters';
import { useChatsStore } from '../../../../store/chats';
import { setSessionConfig } from '../../../../store/session-config';
import { useComposerConfig } from '../useComposerConfig';

const select = (configId: string, currentValue: string, ids: string[]): SessionConfigOption => ({
  type: 'select',
  configId,
  name: configId,
  currentValue,
  options: ids.map((value) => ({ value, name: value })),
});
const list = (model: string, effort: string, mode = 'default') => [
  select('model', model, ['default', 'sonnet', 'opus']),
  select('effort', effort, ['low', 'high', 'max']),
  select('mode', mode, ['default', 'acceptEdits', 'yolo']),
  { type: 'boolean', configId: 'plan', name: 'Plan', currentValue: false } as SessionConfigOption,
];
/** What the embedded page reports for a chat on one provider's connection. */
const page = (chatId: string, adapterId: string, options: SessionConfigOption[] | null) =>
  act(() => setSessionConfig(chatId, adapterId, options));

const ADAPTERS: ComposerAdapter[] = [
  {
    id: 'claude',
    name: 'Claude',
    capabilities: { planMode: true, autoMode: true },
    models: [
      { id: 'sonnet', label: 'Sonnet', supportedEfforts: ['low', 'high'] },
      { id: 'opus', label: 'Opus', supportedEfforts: ['low', 'high', 'max'] },
      { id: 'haiku', label: 'Haiku' },
    ],
  },
  { id: 'codex', name: 'Codex', models: [{ id: 'gpt', label: 'GPT', supportedEfforts: ['low'] }] },
];
const RECORD = { ...chat, model: 'sonnet', effort: 'low' as const, permissionMode: 'default' as const };
const shown = (config: ReturnType<typeof useComposerConfig>) => [
  config.modelLabel,
  config.effort,
  config.permissionMode,
];

beforeEach(() => {
  useAdaptersStore.setState({ adapters: ADAPTERS });
  useChatsStore.setState({ chats: [RECORD], processes: new Map() });
});

it('shows a peer’s change and the session’s choices as soon as the page lists them, leaving the record alone', () => {
  const { result } = renderHook(() => useComposerConfig('chat-1'));
  expect(shown(result.current)).toEqual(['Sonnet', 'low', 'default']);

  page('chat-1', 'claude', list('opus', 'max', 'acceptEdits'));

  expect(shown(result.current)).toEqual(['Opus', 'max', 'acceptEdits']);
  expect(result.current.autoMode).toBe(false);
  const models = (id: string) => result.current.providers.find((p) => p.id === id)?.models.map((m) => m.id);
  expect([models('claude'), models('codex')]).toEqual([['sonnet', 'opus'], ['gpt']]);
  expect(useChatsStore.getState().chats[0]).toEqual(RECORD);
});

it.each([
  ['another chat', 'chat-2', 'claude', list('opus', 'max')],
  ['another provider’s connection', 'chat-1', 'codex', list('opus', 'max')],
  ['a session that left the page', 'chat-1', 'claude', null],
])('shows the chat record over a list for %s', (_name, chatId, adapterId, options) => {
  const { result } = renderHook(() => useComposerConfig('chat-1'));
  page('chat-1', 'claude', list('opus', 'high'));

  page(chatId, adapterId, options);

  expect(shown(result.current)).toEqual(['Sonnet', 'low', 'default']);
});

it('shows a change made here at once, until the next list or a refusal puts the session’s value back', async () => {
  const { result } = renderHook(() => useComposerConfig('chat-1'));
  page('chat-1', 'claude', list('sonnet', 'low'));

  act(() => result.current.setEffort('high'));
  expect(result.current.effort).toBe('high');
  expect(mockedSetChatOption).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'chat-1' }), 'effort', 'high');
  page('chat-1', 'claude', list('sonnet', 'high'));

  mockedSetChatOption.mockRejectedValueOnce(new Error('Effort max is not available'));
  await act(async () => result.current.setEffort('max'));

  expect(result.current.effort).toBe('high');
  expect(useChatsStore.getState().chats[0]).toEqual(RECORD);
});
