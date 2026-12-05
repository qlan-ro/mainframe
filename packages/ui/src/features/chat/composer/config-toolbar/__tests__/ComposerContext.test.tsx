import type { Chat } from '@qlan-ro/mainframe-types';
import {
  createChatThreadState,
  reduceChatThreadState,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { publishCommands } from '../../../commands/command-registry';

const append = vi.fn();
let chatId: string;
let hasChat: boolean;
let empty = true;
vi.mock('@assistant-ui/react', () => ({
  useAui: () => ({ thread: { append } }),
  useAuiState: () => empty,
}));

let mockPercent: number | null = null;
let mockUsage: { totalTokens: number; maxTokens: number } | undefined;
let savedTokens: Partial<Chat> | undefined;
vi.mock('../../../runtime/chat-extras', () => ({
  useChatExtras: () => {
    let state = createChatThreadState(chatId);
    if (hasChat) {
      state = reduceChatThreadState(state, {
        type: 'chat.config.updated',
        chat: { id: chatId, ...savedTokens } as Chat,
      });
    }
    if (mockPercent != null) {
      state = reduceChatThreadState(state, {
        type: 'context.usage',
        totalTokens: 0,
        maxTokens: 200_000,
        ...mockUsage,
        percentage: mockPercent,
      });
    }
    return { state };
  },
}));

import { ComposerContext } from '../ComposerContext';

const renderContext = () => render(<ComposerContext />);
const button = () => screen.getByTestId('composer-context-percent');

beforeEach(() => {
  vi.clearAllMocks();
  chatId = 'existing';
  hasChat = true;
  mockPercent = 40;
  mockUsage = undefined;
  savedTokens = undefined;
  publishCommands([{ name: 'compact', description: 'Compact', source: 'claude' }]);
});

describe('ComposerContext (C2)', () => {
  it('shows 0% for a local draft without a daemon chat', () => {
    mockPercent = null;
    chatId = '__LOCALID_draft';
    hasChat = false;
    renderContext();
    expect(button()).toHaveTextContent('0%');
  });

  it('hides the trigger while the first send is creating the daemon chat', () => {
    mockPercent = null;
    chatId = '__LOCALID_sending';
    hasChat = false;
    empty = false;
    try {
      expect(renderContext().container).toBeEmptyDOMElement();
    } finally {
      empty = true;
    }
  });

  it.each(['existing', 'side-chat', 'fork', '__LOCALID_adopting'])(
    'renders no trigger for an existing empty chat without a usage report (%s)',
    (id) => {
      mockPercent = null;
      chatId = id;
      const { container } = renderContext();
      expect(container).toBeEmptyDOMElement();
    },
  );

  it('renders 95% for a reopened chat with 380000 / 400000 saved tokens', () => {
    mockPercent = null;
    savedTokens = { lastContextTokensInput: 380_000, lastContextTotalTokens: 380_000, lastContextMaxTokens: 400_000 };
    renderContext();
    expect(button()).toHaveAccessibleName('95% context');
    act(() => button().focus());
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '95');
  });

  it('hides the gauge for saved input tokens without a reported window', () => {
    mockPercent = null;
    savedTokens = { lastContextTokensInput: 380_000 };
    expect(renderContext().container).toBeEmptyDOMElement();
  });

  it('shows the percentage in the button name', () => {
    mockPercent = 40;
    mockUsage = { totalTokens: 80_000, maxTokens: 200_000 };

    renderContext();

    expect(button()).toHaveTextContent('40%');
    expect(button()).toHaveAccessibleName('40% context');
  });

  it('is muted at 79%', () => {
    mockPercent = 79;
    renderContext();

    expect(button()).toHaveClass('text-muted-foreground!');
    expect(button()).not.toHaveClass('text-warning!');
  });

  it('turns to warning ink at 80%', () => {
    mockPercent = 80;
    renderContext();

    expect(button()).toHaveClass('text-warning!');
    expect(button()).not.toHaveClass('text-muted-foreground!');
  });

  it('stays warning at 94%, and is signal red at 95%', () => {
    mockPercent = 94;
    const { unmount } = renderContext();
    expect(button()).toHaveClass('text-warning!');
    unmount();

    mockPercent = 95;
    renderContext();
    expect(button()).toHaveClass('text-crit!');
    expect(button()).not.toHaveClass('text-warning!');
  });

  it('opens the labeled card on focus and closes it on Escape', () => {
    mockPercent = 84;
    mockUsage = { totalTokens: 168_000, maxTokens: 200_000 };
    renderContext();

    expect(button()).toHaveAccessibleDescription('168K / 200K tokens');
    act(() => button().focus());
    expect(button()).toHaveFocus();
    expect(button()).toHaveAccessibleDescription('168K / 200K tokens');

    const card = screen.getByRole('dialog', { name: 'Context usage' });
    expect(card).toHaveTextContent('168K / 200K tokens');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '84');
    expect(screen.queryByTestId('composer-context-compact')).toBeNull();

    fireEvent.keyDown(button(), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('withholds Compact conversation below 95% even when the label rounds up', () => {
    mockPercent = 94.6;
    renderContext();
    act(() => button().focus());

    expect(button()).toHaveAccessibleName('95% context');
    expect(screen.queryByRole('button', { name: 'Compact conversation' })).toBeNull();
  });

  it('opens "Compact conversation" at 95% and sends /compact', () => {
    mockPercent = 95;
    renderContext();
    fireEvent.focus(button());
    fireEvent.keyDown(button(), { key: 'Tab' });
    const compact = screen.getByTestId('composer-context-compact');
    expect(compact).toHaveFocus();
    fireEvent.click(compact);

    expect(append).toHaveBeenCalledExactlyOnceWith({ role: 'user', content: [{ type: 'text', text: '/compact' }] });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('disables compact, and says why, for an agent with no compact command', () => {
    publishCommands([]);
    mockPercent = 97;
    renderContext();
    fireEvent.focus(button());

    expect(screen.getByTestId('composer-context-compact')).toBeDisabled();
    expect(screen.getByText('This agent has no compact command')).toBeVisible();
  });
});
