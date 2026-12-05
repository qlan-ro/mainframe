import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import React from 'react';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = () => React.createElement('span');
  return { Terminal: Icon, Check: Icon, Copy: Icon, Bot: Icon, ChevronRight: Icon, ChevronDown: Icon };
});
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn().mockResolvedValue(undefined) }));
vi.mock('expo-haptics', () => ({
  notificationAsync: vi.fn().mockResolvedValue(undefined),
  NotificationFeedbackType: { Success: 'success' },
}));
vi.mock('react-native-reanimated', () => ({
  default: { View: ({ testID }: { testID?: string }) => React.createElement('div', { 'data-testid': testID }) },
  useSharedValue: (v: number) => ({ value: v }),
  useAnimatedStyle: (fn: () => unknown) => fn(),
  withTiming: (v: number) => v,
  withRepeat: (v: number) => v,
  Easing: { linear: (v: number) => v },
}));
vi.mock('../../../../lib/api', () => ({ getToolResultContent: vi.fn() }));

import { useDisclosureStore } from '../../../../store/disclosure';
import { ToolResultChatProvider } from '../chat-scope';
import { RetainScope } from '../retained-disclosure';
import { CollapsibleToolCard } from '../CollapsibleToolCard';
import { BashCard } from '../BashCard';
import { Pill } from '../Pill';
import { TaskGroupCard } from '../TaskGroupCard';

const Card = ({ chat = 'chat-1', id = 'tool-1' }: { chat?: string; id?: string }) => (
  <ToolResultChatProvider value={chat}>
    <RetainScope id={id}>
      <CollapsibleToolCard header={<span>header</span>}>
        <span data-testid="card-body">body</span>
      </CollapsibleToolCard>
    </RetainScope>
  </ToolResultChatProvider>
);

describe('retained disclosure', () => {
  beforeEach(() => useDisclosureStore.getState().reset());

  it('brings a card back open after its row was unmounted and mounted again', () => {
    const first = render(<Card />);
    fireEvent.click(first.getByTestId('mf-tool-card-header'));
    expect(first.queryByTestId('card-body')).not.toBeNull();

    first.unmount();
    const again = render(<Card />);

    expect(again.queryByTestId('card-body')).not.toBeNull();
  });

  it('keeps a collapsed default card collapsed and does not share state with another tool or chat', () => {
    const first = render(<Card />);
    fireEvent.click(first.getByTestId('mf-tool-card-header'));
    first.unmount();

    expect(render(<Card id="tool-2" />).queryByTestId('card-body')).toBeNull();
    expect(render(<Card chat="chat-2" />).queryByTestId('card-body')).toBeNull();
  });

  it('remembers a card the reader closed even when it opens by default', () => {
    const Open = () => (
      <ToolResultChatProvider value="chat-1">
        <RetainScope id="tool-1">
          <CollapsibleToolCard defaultOpen header={<span>header</span>}>
            <span data-testid="card-body">body</span>
          </CollapsibleToolCard>
        </RetainScope>
      </ToolResultChatProvider>
    );
    const first = render(<Open />);
    fireEvent.click(first.getByTestId('mf-tool-card-header'));
    first.unmount();

    expect(render(<Open />).queryByTestId('card-body')).toBeNull();
  });

  it('starts over once the chat is left', () => {
    const first = render(<Card />);
    fireEvent.click(first.getByTestId('mf-tool-card-header'));
    first.unmount();

    useDisclosureStore.getState().clearChat('chat-1');

    expect(render(<Card />).queryByTestId('card-body')).toBeNull();
  });

  it('is an ordinary local state outside a chat', () => {
    const view = render(
      <CollapsibleToolCard header={<span>header</span>}>
        <span data-testid="card-body">body</span>
      </CollapsibleToolCard>,
    );
    fireEvent.click(view.getByTestId('mf-tool-card-header'));
    expect(view.queryByTestId('card-body')).not.toBeNull();
    view.unmount();

    expect(Object.keys(useDisclosureStore.getState().values)).toEqual([]);
  });

  it('keeps "show all" of a command output', () => {
    const output = Array.from({ length: 9 }, (_, i) => `line ${i + 1}`).join('\n');
    const Bash = () => (
      <ToolResultChatProvider value="chat-1">
        <RetainScope id="bash-1">
          <BashCard toolCallId="bash-1" args={{ command: 'ls' }} result={output} />
        </RetainScope>
      </ToolResultChatProvider>
    );
    const first = render(<Bash />);
    expect(first.queryByText('line 9')).toBeNull();
    fireEvent.click(first.getByTestId('mf-bash-expand'));
    expect(first.queryByText('line 9')).not.toBeNull();
    first.unmount();

    expect(render(<Bash />).queryByText('line 9')).not.toBeNull();
  });

  it('keeps an opened pill and an opened subagent group', () => {
    const Wrapped = () => (
      <ToolResultChatProvider value="chat-1">
        <Pill retainId="skill-message" body={<span data-testid="pill-body">details</span>}>
          <span>pill</span>
        </Pill>
        <TaskGroupCard
          block={{ type: 'task_group', agentId: 'agent-1', taskArgs: {}, calls: [{ type: 'text', text: 'inside' }] }}
          renderChild={(call) => <span data-testid="agent-child">{'text' in call ? call.text : ''}</span>}
        />
      </ToolResultChatProvider>
    );
    const first = render(<Wrapped />);
    fireEvent.click(first.getByTestId('mf-pill'));
    fireEvent.click(first.getByTestId('mf-task-group-header'));
    expect(first.queryByTestId('pill-body')).not.toBeNull();
    expect(first.queryByTestId('agent-child')).not.toBeNull();
    first.unmount();

    const again = render(<Wrapped />);
    expect(again.queryByTestId('pill-body')).not.toBeNull();
    expect(again.queryByTestId('agent-child')).not.toBeNull();
  });
});
