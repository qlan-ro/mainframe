import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import React from 'react';
import type { DisplayContent } from '@qlan-ro/mainframe-types';

vi.mock('../../../lib/api', () => ({ recoverQueuedMessage: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../../lib/tool-images', () => ({ loadToolImage: vi.fn(), peekToolImage: vi.fn() }));
vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { Bot: Icon, ListChecks: Icon, TriangleAlert: Icon, Check: Icon, Copy: Icon };
});
vi.mock('react-native-reanimated', () => ({
  default: { View: ({ children }: { children?: React.ReactNode }) => React.createElement('div', null, children) },
  useSharedValue: (v: number) => ({ value: v }),
  useAnimatedStyle: (fn: () => unknown) => fn(),
  withTiming: (v: number) => v,
  withRepeat: (v: number) => v,
  Easing: { linear: (v: number) => v },
}));
vi.mock('../MarkdownText', () => ({
  MarkdownText: ({ text }: { text: string }) => React.createElement('div', { 'data-testid': 'md' }, text),
}));

import { UserTurn } from '../UserTurn';
import { useChatsStore } from '../../../store/chats';
import type { Chat } from '@qlan-ro/mainframe-types';

const text = (t: string): DisplayContent[] => [{ type: 'text', text: t }];

function seedChat(id: string, title: string | undefined) {
  useChatsStore.setState({ chats: [{ id, title } as unknown as Chat] });
}

describe('UserTurn', () => {
  it('renders a plain user turn as the user bubble', () => {
    const { getByTestId, queryByTestId } = render(<UserTurn messageId="m1" content={text('hello')} />);

    expect(getByTestId('user-message-bubble')).toBeTruthy();
    expect(queryByTestId('agent-message-card-m1')).toBeNull();
  });

  it('renders a chat_send turn as a card titled with the sender', () => {
    seedChat('chat_1', 'Planner');
    const raw = '<mainframe-agent-message from="chat_1" kind="send">\nReview the diff\n</mainframe-agent-message>';
    const { getByTestId, queryByTestId, getByText } = render(<UserTurn messageId="m1" content={text(raw)} />);

    expect(getByTestId('agent-message-card-m1')).toBeTruthy();
    expect(queryByTestId('user-message-bubble')).toBeNull();
    expect(getByTestId('agent-message-header').textContent).toBe('Message from Planner');
    expect(getByText('Review the diff')).toBeTruthy();
  });

  it('titles a launched chat with the raw id until the sender is loaded', () => {
    useChatsStore.setState({ chats: [] });
    const raw = '<mainframe-agent-message from="chat_9" kind="launch">\nGo\n</mainframe-agent-message>';
    const { getByTestId } = render(<UserTurn messageId="m2" content={text(raw)} />);

    expect(getByTestId('agent-message-header').textContent).toBe('Started by chat chat_9');
  });

  it('renders a dropped notice without attributing a sender', () => {
    seedChat('chat_2', 'Target');
    const raw = '<mainframe-agent-message from="chat_2" kind="dropped">\nNot delivered.\n</mainframe-agent-message>';
    const { getByTestId } = render(<UserTurn messageId="m3" content={text(raw)} />);

    expect(getByTestId('agent-message-header').textContent).toBe('Message not delivered');
  });

  it('renders batched task results with status and child title, and opens the child', () => {
    seedChat('child_a', 'Write tests');
    const raw =
      '<mainframe-task-result task="task_a" chat="child_a" status="completed">\nAll good\n</mainframe-task-result>\n\n' +
      '<mainframe-task-result task="task_b" chat="child_b" status="waiting_for_children">\nBoom\n</mainframe-task-result>';
    const onOpenChat = vi.fn();
    const { getByTestId } = render(<UserTurn messageId="m4" content={text(raw)} onOpenChat={onOpenChat} />);

    expect(getByTestId('agent-task-result-task_a').textContent).toContain('Task result · completed · Write tests');
    expect(getByTestId('agent-task-result-task_b').textContent).toContain('waiting for children');
    fireEvent.click(getByTestId('agent-task-result-open-task_a'));
    expect(onOpenChat).toHaveBeenCalledWith('child_a');
  });

  it('falls back to the user bubble for malformed markup', () => {
    const raw = '<mainframe-agent-message from="chat_1" kind="send">never closed';
    const { getByTestId, queryByTestId } = render(<UserTurn messageId="m5" content={text(raw)} />);

    expect(getByTestId('user-message-bubble')).toBeTruthy();
    expect(queryByTestId('agent-message-card-m5')).toBeNull();
  });

  it('hides the session-reference preamble from the user bubble', () => {
    const raw = 'Referenced session @session[Fix login]: /t/a.jsonl\n\nlook at @session[Fix login]';
    const { getByText, queryByText } = render(<UserTurn messageId="m6" content={text(raw)} />);

    expect(getByText('look at @Fix login')).toBeTruthy();
    expect(queryByText(/Referenced session/)).toBeNull();
  });
});
