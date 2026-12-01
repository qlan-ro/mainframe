import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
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
vi.mock('@/features/session-panel/use-context-percent', () => ({ useContextPercent: () => mockPercent }));

let mockUsage: { totalTokens: number; maxTokens: number } | undefined;
vi.mock('../../../runtime/chat-extras', () => ({
  useChatExtras: () => ({ state: { contextUsage: mockUsage, chatId, chatConfig: hasChat ? { id: chatId } : null } }),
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
    mockUsage = { totalTokens: 80_000, maxTokens: 200_000 };
    renderContext();

    fireEvent.focus(button());

    const card = screen.getByRole('dialog', { name: 'Context usage' });
    expect(card).toHaveTextContent('80K / 200K tokens');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
    expect(screen.queryByTestId('composer-context-compact')).toBeNull();

    fireEvent.keyDown(button(), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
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
