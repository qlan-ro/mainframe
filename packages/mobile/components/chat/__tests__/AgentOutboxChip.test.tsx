import { act, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('lucide-react-native', () => ({ Bot: () => null, X: () => null }));
vi.mock('../../../lib/api', () => ({ cancelAgentOutboxEntry: vi.fn() }));

import { AgentOutboxChip } from '../AgentOutboxChip';
import { useChatsStore } from '../../../store/chats';
import { routeEvent } from '../../../lib/event-router';

const held = [{ entryId: 'e1', fromChatId: 'task', preview: 'pong' }];

beforeEach(() => {
  useChatsStore.setState({
    chats: [
      { id: 'parent', title: 'Parent', agentOutbox: held } as unknown as Chat,
      { id: 'task', title: 'Ping pong test' } as unknown as Chat,
    ],
  });
});

it('shows the held message, then drops the chip when the daemon delivers it and omits the outbox', () => {
  render(<AgentOutboxChip chatId="parent" />);
  expect(screen.getByText('1 message from "Ping pong test" after this turn')).toBeTruthy();

  act(() => {
    // Once delivered the daemon's Chat has no `agentOutbox` key at all (skip-if-empty).
    routeEvent({ type: 'chat.updated', chat: { id: 'parent', title: 'Parent', isRunning: false } } as never);
  });

  expect(screen.queryByTestId('chat-agent-outbox')).toBeNull();
});
