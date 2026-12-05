import { describe, it, expect, beforeEach } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { useChatsStore } from '../chats';
import { routeEvent } from '../../lib/event-router';

const childChat = { id: 'child', projectId: 'p', delegation: { taskId: 't1', role: 'review', status: 'running' } };

describe('delegated_task.updated', () => {
  beforeEach(() => {
    useChatsStore.setState({ chats: [childChat as unknown as Chat, { id: 'other' } as unknown as Chat] });
  });

  it('updates the child chat delegation in place', () => {
    routeEvent({
      type: 'delegated_task.updated',
      task: {
        id: 't1',
        parentChatId: 'parent',
        childChatId: 'child',
        role: 'review',
        status: 'completed',
        depth: 1,
        delivery: 'pending',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    });

    const chats = useChatsStore.getState().chats;
    expect(chats.find((c) => c.id === 'child')?.delegation).toEqual({
      taskId: 't1',
      role: 'review',
      status: 'completed',
    });
    expect(chats.find((c) => c.id === 'other')?.delegation).toBeUndefined();
  });

  it('ignores a task whose child chat is not loaded', () => {
    const before = useChatsStore.getState().chats;
    routeEvent({
      type: 'delegated_task.updated',
      task: {
        id: 't9',
        parentChatId: 'parent',
        childChatId: 'missing',
        role: 'general',
        status: 'running',
        depth: 1,
        delivery: 'pending',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    });
    expect(useChatsStore.getState().chats).toBe(before);
  });
});
