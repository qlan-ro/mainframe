/** A chat tab's body stays mounted behind another tab, so what it holds is not lost. */
import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { RunTab } from '@/store/run-pane';

const Shown = vi.hoisted(() => ({
  as: (name: string) =>
    function Stub({ active }: { active: boolean }) {
      return <div data-testid="content" data-shown={`${name}, in front: ${active}`} />;
    },
}));
vi.mock('../ChatTabBody', () => ({
  ChatTabBody: ({ active }: { active: boolean }) => {
    const [text, setText] = useState('');
    return (
      <div data-testid="content" data-shown={`chat, in front: ${active}`}>
        <input aria-label="Message" value={text} onChange={(e) => setText(e.target.value)} />
      </div>
    );
  },
}));
vi.mock('../SideChatTabBody', () => ({ SideChatTabBody: Shown.as('side') }));
vi.mock('../SubagentTabBody', () => ({ SubagentTabBody: Shown.as('agent') }));
vi.mock('../WorkflowAgentTabBody', () => ({ WorkflowAgentTabBody: Shown.as('workflow agent') }));

import { conversationProps, heldConversation, trackConversationFocus } from '@/lib/conversation-focus';
import { ConversationTabBody } from '../ConversationTabBody';

const fork: RunTab = { id: 'chat-f', kind: 'chat', title: 'Fork', chatId: 'f', role: 'fork' };
const agent: RunTab = { id: 'agent-c', kind: 'agent', title: 'Agent', chatId: 'p', toolCallId: 'c' };

it.each<[string, RunTab, held: string | null]>([
  ['chat', fork, 'f'],
  ['side', { ...fork, role: 'side' }, 'f'],
  ['agent', agent, null],
  ['workflow agent', { ...agent, toolCallId: undefined, workflowAgent: { taskId: 't', agentIndex: 0 } }, null],
])('mounts a %s tab once shown, tells it whether it is in front, and holds its own conversation', (name, tab, held) => {
  const untrack = trackConversationFocus();
  const { rerender } = render(<ConversationTabBody tab={tab} active={false} />);
  expect(screen.queryByTestId('content')).toBeNull();

  const others = (active: boolean) => (
    <>
      <div data-testid="other" tabIndex={-1} />
      <div {...conversationProps('main')} tabIndex={-1} data-testid="main" />
      <ConversationTabBody tab={tab} active={active} />
    </>
  );
  rerender(others(true));
  const focus = (testId: string) => act(() => screen.getByTestId(testId).focus());
  focus('main');
  expect(heldConversation()).toBe('main');
  focus(`workspace-conversation-${tab.id}`);
  expect(heldConversation()).toBe(held);
  focus('other');
  expect(heldConversation()).toBeNull();
  untrack();

  expect(screen.getByTestId('content').dataset.shown).toBe(`${name}, in front: true`);
  rerender(others(false));
  expect(screen.getByTestId('content').dataset.shown).toBe(`${name}, in front: false`);
});

it('keeps its content while another tab is in front, out of reach', () => {
  const { rerender } = render(<ConversationTabBody tab={fork} active />);
  const field = () => screen.getByLabelText<HTMLInputElement>('Message');
  const body = screen.getByTestId('workspace-conversation-chat-f');
  fireEvent.change(field(), { target: { value: 'half a thought' } });
  rerender(<ConversationTabBody tab={fork} active={false} />);
  expect(body).toHaveAttribute('inert');
  expect(body).toHaveAttribute('data-conversation-tab', 'hidden');
  rerender(<ConversationTabBody tab={fork} active />);
  expect(body).not.toHaveAttribute('inert');
  expect(body).toHaveAttribute('data-conversation-tab', 'active');
  expect(field().value).toBe('half a thought');
});

it.each([
  [{ ...fork, chatId: undefined }, 'Fork: no chat to show'],
  [{ ...agent, toolCallId: undefined }, 'Agent: no agent to show'],
])('says so for a corrupt remembered tab', (tab, text) => {
  render(<ConversationTabBody tab={tab} active />);
  expect(screen.getByText(text)).toBeInTheDocument();
});
