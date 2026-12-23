import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ParsedAgentText } from '@qlan-ro/mainframe-client-core/transcript/markers/agent-message';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AgentMessageCard } from '../AgentMessageCard';

const TITLES: Record<string, string> = { parent_1: 'Fix the login flow', c1: 'Review PR 12853' };
vi.mock('../../orchestration/use-session-items', () => ({ useChatTitle: (chatId: string) => TITLES[chatId] }));

type AgentMessage = Extract<ParsedAgentText, { type: 'agent-message' }>['message'];

function show(parsed: ParsedAgentText) {
  render(
    <TooltipProvider>
      <AgentMessageCard messageId="m" parsed={parsed} />
    </TooltipProvider>,
  );
}
const showMessage = (message: AgentMessage) => show({ type: 'agent-message', message });

describe('AgentMessageCard', () => {
  it.each([
    ['launch', 'chat_1', 'Started by chat chat_1'],
    ['task', 'parent_1', 'From Fix the login flow'],
    ['send', 'parent_1', 'From Fix the login flow'],
  ] as const)('draws a %s from %s as an attributed user bubble', (kind, fromChatId, attribution) => {
    showMessage({ kind, fromChatId, body: 'Do **this**' });
    const card = screen.getByTestId('chat-agent-message-card-m');
    expect(card).toHaveAttribute('data-align', 'end');
    expect(card).toHaveClass('max-w-[85%]');
    expect(screen.getByTestId('chat-agent-message-attribution').textContent).toBe(attribution);
    expect(screen.getByTestId('chat-user-bubble')).toHaveTextContent('Do this');
    expect(screen.getByText('this').tagName).toBe('STRONG');
  });

  it('clamps a long task prompt and expands it on demand', () => {
    showMessage({ kind: 'task', fromChatId: 'parent_1', body: 'Review it. '.repeat(60) });
    const toggle = screen.getByRole('button', { name: 'Read more' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true');
  });

  it.each([
    ['chat_2', 'another chat'],
    ['c1', '“Review PR 12853”'],
  ])('draws a send dropped on its way to %s as a notice that names the chat, never its id', (fromChatId, name) => {
    const body = `Your queued message to ${fromChatId} was not delivered: ${fromChatId}'s permission mode changed.`;
    showMessage({ kind: 'dropped', fromChatId, body });
    expect(screen.getByTestId('chat-agent-message-card-m').textContent).toBe(
      `Message not deliveredYour queued message to ${name} was not delivered: that chat's permission mode changed.`,
    );
    expect(screen.queryByTestId('chat-agent-message-attribution')).toBeNull();
    expect(screen.queryByTestId('chat-user-bubble')).toBeNull();
  });

  it('keeps each task result whose row is not loaded as a line that opens on it', () => {
    show({
      type: 'task-results',
      results: [
        { taskId: 't1', chatId: 'c1', status: 'completed', body: 'Done **well**' },
        { taskId: 't2', chatId: 'c2', status: 'cancelled', body: '' },
        { taskId: 't3', chatId: 'c3', status: 'waiting_for_children', body: '' },
      ],
    });
    const first = screen.getByTestId('chat-task-result-t1');
    expect(first).toHaveTextContent('Task result Review PR 12853·completed');
    expect(screen.queryByText('well')).toBeNull();
    fireEvent.click(first);
    expect(screen.getByText('well').tagName).toBe('STRONG');
    // Stopped, never cancelled (T1c); nothing came back to open.
    expect(screen.getByTestId('chat-task-result-t2')).toHaveTextContent('c2·stopped');
    expect(screen.getByTestId('chat-task-result-t2')).toBeDisabled();
    expect(screen.getByTestId('chat-task-result-t3')).toHaveTextContent('c3·waiting for children');
  });
});
