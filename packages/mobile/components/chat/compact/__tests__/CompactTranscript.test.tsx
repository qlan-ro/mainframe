import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = () => React.createElement('span');
  return {
    Check: Icon,
    CircleHelp: Icon,
    CircleX: Icon,
    Clock: Icon,
    Octagon: Icon,
    ChevronRight: Icon,
    ChevronDown: Icon,
    Copy: Icon,
    GitFork: Icon,
  };
});
vi.mock('../../../ui/spin', () => ({
  Spin: ({ testID }: { testID?: string }) => React.createElement('i', { 'data-testid': testID }),
}));
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn().mockResolvedValue(undefined) }));
vi.mock('expo-haptics', () => ({ notificationAsync: vi.fn(), NotificationFeedbackType: { Success: 'success' } }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn().mockResolvedValue(null), setItem: vi.fn(), removeItem: vi.fn() },
}));
vi.mock('../../../../lib/api', () => ({ getToolResultContent: vi.fn() }));
vi.mock('../../UserTurn', () => ({ UserTurn: () => null }));
vi.mock('../../ImageLightbox', () => ({ ImageLightbox: () => null }));
vi.mock('../../MarkdownText', () => ({
  MarkdownText: ({ text }: { text: string }) => React.createElement('p', null, text),
}));
vi.mock('../../tools', () => ({
  ToolCardRouter: ({ toolCall }: { toolCall: { id: string } }) =>
    React.createElement('div', { 'data-testid': `card-${toolCall.id}` }, `card ${toolCall.id}`),
}));
vi.mock('../../tools/TaskGroupCard', () => ({ TaskGroupCard: () => null }));

import type { DisplayMessage } from '@qlan-ro/mainframe-types';
import { MessageList } from '../../MessageList';
import { useSettingsStore } from '../../../../store/settings';
import { disclosureKey, useDisclosureStore } from '../../../../store/disclosure';
import { CompactDisclosureRow } from '../CompactDisclosureRow';
import { call, final, message, source, text, user, work } from '../../../../lib/compact/__tests__/fixtures';

const commentary = (id: string, value = 'Looking around') =>
  text(value, [source(id, { phase: 'commentary' })], { itemId: id, key: JSON.stringify([id, 0]) });
const turn = (): DisplayMessage[] => [
  user('u'),
  message('m1', [
    commentary('c1'),
    work('t1', 'Read', { file_path: 'src/a.ts' }),
    work('t2', 'Bash', { command: 'pnpm test' }),
  ]),
  message('m2', [work('t3', 'Edit', { file_path: 'src/a.ts' })]),
  message('m3', [final('All done.', { timing: { startedAtMs: 1000, completedAtMs: 4000, durationMs: 3000 } })]),
];
const plainTurn = (): DisplayMessage[] => [
  user('u'),
  message('m1', [text('Looking around'), call('t1', 'Read', { file_path: 'src/a.ts' })]),
  message('m2', [text('All done.')]),
];

const compact = () => useSettingsStore.setState({ transcript: 'compact' });
const toggleOf = (re: RegExp) =>
  screen.getAllByRole('button').find((b) => re.test(b.getAttribute('aria-label') ?? ''))!;

beforeEach(() => {
  useDisclosureStore.getState().reset();
  useSettingsStore.setState({ transcript: 'detailed' });
});

describe('Detailed stays as it was', () => {
  it('draws every block as its own piece, with no rows or headers', () => {
    render(<MessageList messages={turn()} chatId="chat" />);

    expect(screen.queryByText(/Worked for/)).toBeNull();
    expect(screen.queryAllByTestId(/^mf-compact-/)).toHaveLength(0);
    expect(screen.getByText('Looking around')).toBeTruthy();
  });
});

describe('Compact', () => {
  beforeEach(compact);

  it('folds a finished turn\'s work behind "Worked for" and leaves the answer outside', () => {
    render(<MessageList messages={turn()} chatId="chat" />);

    expect(screen.getByRole('button', { name: 'Worked for 3.00s' })).toBeTruthy();
    expect(screen.queryByText('Looking around')).toBeNull();
    expect(screen.queryByTestId(/^mf-compact-row-/)).toBeNull();
    expect(screen.getByText('All done.')).toBeTruthy();
  });

  it('opens the turn to show its commentary and one group for work spread over messages', () => {
    render(<MessageList messages={turn()} chatId="chat" />);

    fireEvent.click(screen.getByRole('button', { name: 'Worked for 3.00s' }));

    expect(screen.getByText('Looking around')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Edited a file, read files, ran a command' })).toHaveLength(1);
  });

  it("lists a group's steps as rows and opens a row onto the same card Detailed draws", () => {
    render(<MessageList messages={turn()} chatId="chat" />);
    fireEvent.click(screen.getByRole('button', { name: 'Worked for 3.00s' }));

    const group = toggleOf(/^Edited a file, read files/);
    expect(group.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(group);
    expect(group.getAttribute('aria-expanded')).toBe('true');

    const labels = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'));
    expect(labels).toEqual(expect.arrayContaining(['Read src/a.ts', 'Tests passed', 'Edited src/a.ts']));
    expect(screen.queryByTestId('card-t1')).toBeNull();

    fireEvent.click(toggleOf(/^Read src\/a.ts$/));
    expect(screen.getByTestId('card-t1')).toBeTruthy();
  });

  it('keeps every step visible and untouched for a chat from an older daemon, grouping within each message', () => {
    render(<MessageList messages={plainTurn()} chatId="chat" />);

    expect(screen.queryByText(/Worked for|Work details/)).toBeNull();
    expect(screen.getByText('Looking around')).toBeTruthy();
    expect(screen.getByText('All done.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Read files' })).toBeTruthy();
  });

  it('names what is running on an open group, and settles into a summary when it completes', () => {
    const running = [user('u'), message('m1', [call('t1', 'Bash', { command: 'pnpm test' }, 'in_progress')])];
    const view = render(<MessageList messages={running} chatId="chat" isWorking />);
    expect(screen.getByTestId('mf-compact-spin')).toBeTruthy();
    expect(screen.getByText('Running tests')).toBeTruthy();

    view.rerender(
      <MessageList
        messages={[user('u'), message('m1', [call('t1', 'Bash', { command: 'pnpm test' })])]}
        chatId="chat"
      />,
    );
    expect(screen.getByText('Ran a command')).toBeTruthy();
    expect(screen.queryByTestId('mf-compact-spin')).toBeNull();
  });

  it('never folds work whose turn was cut short', () => {
    const cancelled = turn();
    cancelled[3] = message('m3', [final('Stopped.', { state: 'cancelled' })]);
    render(<MessageList messages={cancelled} chatId="chat" />);

    expect(screen.queryByRole('button', { name: /Worked for|Work details/ })).toBeNull();
    expect(screen.getByText('Looking around')).toBeTruthy();
    expect(toggleOf(/^Edited a file, read files/)).toBeTruthy();
  });

  it('keeps a group open across an older page loading in front of it', () => {
    const [u, , m2, m3] = turn();
    const view = render(<MessageList messages={[u!, m2!, m3!]} chatId="chat" />);
    fireEvent.click(screen.getByRole('button', { name: 'Worked for 3.00s' }));
    const group = toggleOf(/^Edited a file$/);
    fireEvent.click(group);
    expect(toggleOf(/^Edited src\/a.ts$/)).toBeTruthy();

    // The older page arrives: the turn's earlier calls join the same group.
    view.rerender(<MessageList messages={turn()} chatId="chat" />);

    expect(toggleOf(/^Edited a file, read files/).getAttribute('aria-expanded')).toBe('true');
    expect(toggleOf(/^Edited src\/a.ts$/)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Worked for/ })).toHaveLength(1);
  });

  it('forgets what was opened once the chat is left, folding the turn again', () => {
    const first = render(<MessageList messages={turn()} chatId="chat" />);
    fireEvent.click(screen.getByRole('button', { name: 'Worked for 3.00s' }));
    fireEvent.click(toggleOf(/^Edited a file, read files/));
    first.unmount();

    render(<MessageList messages={turn()} chatId="chat" />);

    expect(screen.getByRole('button', { name: 'Worked for 3.00s' }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('Looking around')).toBeNull();
  });

  it('keeps a row open when only the row is dropped from the list and drawn again', () => {
    const Row = () => (
      <CompactDisclosureRow memberKeys={[disclosureKey('chat', [], 'm1', 'tool:t1')]} label="Read src/a.ts" icon={null}>
        <span data-testid="details">details</span>
      </CompactDisclosureRow>
    );
    const first = render(<Row />);
    fireEvent.click(screen.getByRole('button', { name: 'Read src/a.ts' }));
    first.unmount();

    render(<Row />);

    expect(screen.getByRole('button', { name: 'Read src/a.ts' }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('details')).toBeTruthy();
  });

  it('shows Copy on settled rows only, and Fork on the last drawn row of a run', () => {
    const messages = [...turn(), user('u2'), message('m4', [final('Later.', { turnId: 'turn-2' }, 'final-2')])];
    render(<MessageList messages={messages} chatId="chat" onFork={async () => {}} />);

    expect(screen.getAllByTestId('assistant-message-copy')).toHaveLength(2);
    expect(screen.getAllByTestId('assistant-message-fork')).toHaveLength(2);
  });

  it('waits to offer Copy until the live turn settles', () => {
    const messages = [user('u'), message('m1', [final('Typing…')])];
    const view = render(<MessageList messages={messages} chatId="chat" isWorking />);
    expect(screen.queryByTestId('assistant-message-copy')).toBeNull();

    view.rerender(<MessageList messages={messages} chatId="chat" isWorking={false} />);
    expect(screen.getByTestId('assistant-message-copy')).toBeTruthy();
  });

  it("lands a find hit inside folded work on the turn's header", () => {
    render(<MessageList messages={turn()} chatId="chat" highlightId="m2" highlightItemId="t3" />);

    const tint = screen.getByTestId('mf-find-highlight');
    expect(within(tint).getByRole('button', { name: 'Worked for 3.00s' })).toBeTruthy();
  });

  it('opens a subagent row onto its steps, drawn as rows too', () => {
    const agent = {
      type: 'task_group',
      agentId: 'agent-1',
      taskArgs: { subagent_type: 'Explore' },
      calls: [call('n1', 'Read', { file_path: 'lib/x.ts' })],
      compact: { status: 'completed' },
    } as never;
    render(<MessageList messages={[user('u'), message('m1', [agent])]} chatId="chat" />);

    fireEvent.click(toggleOf(/^Ran agent Explore$/));

    expect(screen.getByTestId('mf-compact-nested')).toBeTruthy();
    expect(within(screen.getByTestId('mf-compact-nested')).getByRole('button', { name: 'Read files' })).toBeTruthy();
  });

  it('shows an elapsed time only when the daemon supplied one', async () => {
    const timed = call('t1', 'Bash', { command: 'pnpm test' }, 'completed', {
      timing: { startedAt: Date.now() - 65_000, completedAt: Date.now() - 1000 },
    });
    const view = render(<MessageList messages={[user('u'), message('m1', [timed])]} chatId="chat" />);
    fireEvent.click(toggleOf(/^Ran a command$/));
    expect(screen.getByTestId('mf-compact-elapsed').textContent).toBe('1:04');
    view.unmount();

    render(
      <MessageList
        messages={[user('u'), message('m1', [call('t1', 'Bash', { command: 'pnpm test' })])]}
        chatId="chat"
      />,
    );
    fireEvent.click(toggleOf(/^Ran a command$/));
    expect(screen.queryByTestId('mf-compact-elapsed')).toBeNull();
    await act(async () => {});
  });
});
