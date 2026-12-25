// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getEffectiveModel } from '../api/adapters';
import { useCliModel } from '../use-cli-model';

vi.mock('../api/adapters', () => ({ getEffectiveModel: vi.fn() }));
beforeEach(() => {
  vi.mocked(getEffectiveModel).mockReset();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

const settle = () => act(async () => {});

it('reads the project’s model, then retries a chat whose CLI is still starting', async () => {
  vi.mocked(getEffectiveModel).mockResolvedValueOnce('gpt-private');
  const { result, rerender } = renderHook(({ chatId }) => useCliModel(31415, 'codex', 'project', chatId, undefined), {
    initialProps: { chatId: undefined as string | undefined },
  });
  await settle();
  expect(result.current).toBe('gpt-private');

  vi.mocked(getEffectiveModel).mockResolvedValueOnce(null).mockResolvedValue('gpt-running');
  rerender({ chatId: 'starting' });
  expect(result.current).toBeNull();
  await settle();
  expect(result.current).toBeNull();
  await act(async () => vi.advanceTimersByTimeAsync(5000));
  expect(result.current).toBe('gpt-running');
});

it.each([
  ['chats', 'old', undefined, 'new', undefined],
  ['folders before the first message', undefined, '/api', undefined, '/docs'],
])('discards old responses after switching %s', async (_what, chat, folder, nextChat, nextFolder) => {
  let resolveOld!: (model: string) => void;
  vi.mocked(getEffectiveModel)
    .mockReturnValueOnce(new Promise((resolve) => (resolveOld = resolve)))
    .mockResolvedValueOnce('claude-opus-5');
  const { result, rerender } = renderHook((at) => useCliModel(31415, 'claude', 'project', at.chat, at.folder), {
    initialProps: { chat, folder },
  });
  rerender({ chat: nextChat, folder: nextFolder });
  await settle();
  expect(result.current).toBe('claude-opus-5');
  await act(async () => resolveOld('claude-fable-5-1'));
  expect(result.current).toBe('claude-opus-5');
});
