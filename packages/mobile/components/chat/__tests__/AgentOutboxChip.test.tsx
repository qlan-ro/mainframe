import { act, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Chat, Project } from '@qlan-ro/mainframe-types';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('../../../lib/api', () => ({ cancelAgentOutboxEntry: vi.fn() }));

import { AgentOutboxChip } from '../AgentOutboxChip';
import { useBots } from '../../../lib/bot-names';
import { useProjectsStore } from '../../../store/projects';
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

it('names a bot that wrote with its project', () => {
  const chats = useChatsStore.getState().chats.map((chat) => ({ ...chat, projectId: 'p' }));
  useChatsStore.setState({ chats });
  useBots.setState({ bots: new Map([['task', { name: 'Coordinator', coordinator: true }]]) });
  useProjectsStore.setState({ projects: [{ id: 'p', name: 'Northwind' } as Project] });
  render(<AgentOutboxChip chatId="parent" />);
  expect(screen.getByText('1 message from "Northwind / Coordinator" after this turn')).toBeTruthy();
  useBots.setState({ bots: new Map() });
});

it('says once that a task result was not delivered, and offers its retry at once', () => {
  const stalled = {
    entryId: 'r1',
    fromChatId: 'task',
    preview: 'Ping pong',
    systemOriginated: true,
    delivery: 'stalled',
  };
  useChatsStore.setState({ chats: [{ id: 'parent', title: 'Parent', agentOutbox: [stalled] } as unknown as Chat] });
  render(<AgentOutboxChip chatId="parent" />);
  expect(screen.getAllByText(/not delivered/)).toHaveLength(1);
  expect(screen.getByTestId('chat-agent-outbox-stalled-toggle').textContent).toContain(
    'Sub-agent’s result not delivered',
  );
  expect(screen.getByTestId('chat-agent-outbox-retry-r1')).toBeTruthy();
});
