import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DaemonEvent, SessionContext } from '@qlan-ro/mainframe-types';

const fake = vi.hoisted(() => ({
  getSessionContext: vi.fn(),
  chatId: 'chat-1',
  emit: (_event: DaemonEvent) => {},
}));
vi.mock('@/lib/api/context', () => ({ getSessionContext: fake.getSessionContext }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => ({ chatId: fake.chatId }) }));
vi.mock('@/lib/daemon/ws-client', () => ({
  daemonWs: {
    onEvent: (handler: typeof fake.emit) => {
      fake.emit = handler;
      return () => {};
    },
  },
}));

import { useSessionContext } from '../use-session-context';

const context = (file: string) => ({ projectFiles: [{ path: file }] }) as SessionContext;

beforeEach(() => {
  vi.useFakeTimers();
  fake.getSessionContext.mockReset().mockResolvedValue(context('AGENTS.md'));
  fake.chatId = 'chat-1';
});
afterEach(() => {
  vi.useRealTimers();
});

it('reads the active chat’s context, and again (debounced) only when that chat’s changes', () => {
  renderHook(() => useSessionContext());
  expect(fake.getSessionContext).toHaveBeenCalledExactlyOnceWith(31415, 'chat-1');

  act(() => fake.emit({ type: 'context.updated', chatId: 'other' } as DaemonEvent));
  act(() => vi.advanceTimersByTime(600));
  expect(fake.getSessionContext).toHaveBeenCalledTimes(1);

  act(() => fake.emit({ type: 'context.updated', chatId: 'chat-1' } as DaemonEvent));
  act(() => vi.advanceTimersByTime(600));
  expect(fake.getSessionContext).toHaveBeenCalledTimes(2);
});

it('ignores a response that arrives after switching to another chat', async () => {
  let answerOld!: (value: SessionContext) => void;
  fake.getSessionContext.mockReturnValueOnce(new Promise((resolve) => (answerOld = resolve)));
  const { result, rerender } = renderHook(() => useSessionContext());
  fake.chatId = 'chat-2';
  await act(async () => rerender());
  await act(async () => answerOld(context('CLAUDE.md')));
  expect(result.current.context).toEqual(context('AGENTS.md'));
});

it('says when the read failed, and reads again when asked', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  fake.getSessionContext.mockRejectedValueOnce(new Error('offline'));
  const { result } = renderHook(() => useSessionContext());
  await act(async () => {});
  expect(result.current).toMatchObject({ context: null, failed: true });
  await act(async () => result.current.retry());
  expect(result.current).toMatchObject({ context: context('AGENTS.md'), failed: false });
});
