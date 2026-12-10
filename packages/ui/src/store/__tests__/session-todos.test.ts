// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { DaemonEvent } from '@qlan-ro/mainframe-types';

let emit: (e: DaemonEvent) => void = () => {};
const unsub = vi.fn();
vi.mock('@/lib/daemon/ws-client', () => ({
  daemonWs: {
    onEvent: (h: (e: DaemonEvent) => void) => {
      emit = h;
      return unsub;
    },
  },
}));

import { installSessionTodosSubscriber, useSessionTodos, useSessionTodosStore } from '../session-todos';

const todo = (content: string, status: 'pending' | 'in_progress' | 'completed') => ({
  content,
  status,
  activeForm: `${content}ing`,
});

beforeEach(() => {
  useSessionTodosStore.setState({ byChat: {} });
  emit = () => {};
});

describe('session-todos store', () => {
  it('stores todos per chat, the latest event replacing the prior list', () => {
    installSessionTodosSubscriber();
    emit({ type: 'todos.updated', chatId: 'c1', todos: [todo('A', 'pending')] } as DaemonEvent);
    emit({ type: 'todos.updated', chatId: 'c2', todos: [todo('C', 'pending')] } as DaemonEvent);
    emit({ type: 'todos.updated', chatId: 'c1', todos: [todo('B', 'completed')] } as DaemonEvent);
    emit({ type: 'context.updated', chatId: 'c1' } as DaemonEvent);
    expect(useSessionTodosStore.getState().byChat).toEqual({
      c1: [todo('B', 'completed')],
      c2: [todo('C', 'pending')],
    });
  });

  it('useSessionTodos keeps one empty reference until todos arrive, then reflects them', () => {
    const { result, rerender } = renderHook(() => useSessionTodos('c1'));
    const empty = result.current;
    expect(empty).toEqual([]);
    rerender();
    expect(result.current).toBe(empty);
    act(() => {
      installSessionTodosSubscriber();
      emit({ type: 'todos.updated', chatId: 'c1', todos: [todo('A', 'in_progress')] } as DaemonEvent);
    });
    expect(result.current).toEqual([todo('A', 'in_progress')]);
  });
});
