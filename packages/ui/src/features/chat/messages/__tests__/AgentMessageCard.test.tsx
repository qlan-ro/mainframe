import { droppedContent } from '../DroppedDraft';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { parseAgentText, type ParsedAgentText } from '@qlan-ro/mainframe-client-core/transcript/markers/agent-message';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AgentMessageCard } from '../AgentMessageCard';

const TITLES: Record<string, string> = { parent_1: 'Fix the login flow', c1: 'Review PR 12853' };
const openSender = vi.fn();
vi.mock('../../orchestration/use-session-items', () => ({
  useOpenSender: (id: string) => (id === 'parent_1' ? openSender : undefined),
  useChatTitle: (chatId: string) => TITLES[chatId],
}));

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
    ['launch', 'chat_1', 'Started by another chat'],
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

  it.each([
    ['parent_1', 'From Fix the login flow'],
    ['gone_1', 'From Say "hi" (twice)'],
  ])('says who delegated a task once, by title, never by the id %s', (id, attribution) => {
    const preface = `This is a task delegated by chat ${id} ("Say "hi" (twice)"). Your final reply is returned to it as the task result.`;
    show(
      parseAgentText(
        `<mainframe-agent-message from="${id}" kind="task">\n${preface}\n\nReview it.\n</mainframe-agent-message>`,
      )!,
    );
    expect(screen.getByTestId('chat-agent-message-card-m').textContent).toBe(`${attribution}Review it.`);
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
    expect(screen.getByRole('button', { name: /Message not delivered/ })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('chat-agent-message-card-m')).toHaveTextContent(
      `Message to ${name} was not delivered: that chat's permission mode changed.`,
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

it('opens an available sender and leaves unavailable names plain', () => {
  showMessage({ kind: 'send', fromChatId: 'parent_1', body: 'Check' });
  fireEvent.click(screen.getByRole('button', { name: TITLES.parent_1 }));
  expect(openSender).toHaveBeenCalledOnce();
  showMessage({ kind: 'send', fromChatId: 'c1', body: 'Check' });
  expect(screen.queryByRole('button', { name: TITLES.c1 })).toBeNull();
});

it('keeps the original message separate from the failure reason', () => {
  expect(droppedContent(JSON.stringify({ reason: 'Unavailable', unsent: '  Read this.\n' }))).toEqual({
    reason: 'Unavailable',
    unsent: '  Read this.\n',
  });
});
