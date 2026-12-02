/** The transcript's message chrome: the path menu, copying a reply, footers and times. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { assistant, bash, plainList, prompt, running, stamp, stamps, system, text, user } from './fixtures';
import { show } from './transcript-harness';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue(''),
}));

beforeEach(() => useUiPrefs.setState({ finishedWork: 'fold', showRunningSteps: false }));
afterEach(() => vi.clearAllMocks());

describe('the path menu', () => {
  it('wraps a message once, and none wraps the error a turn ended on', () => {
    show([user('Hi'), assistant([bash('b', 'ls'), text('Done')])]);
    expect(screen.getAllByTestId('chat-message-menu-trigger')).toHaveLength(1);
  });
  it('is not on an error', () => {
    show([user('Hi'), assistant([text('Boom')], 'e', { custom: { errorText: 'Provider disconnected' } })]);
    expect(screen.getByTestId('chat-error-block')).toHaveTextContent('Provider disconnected');
    expect(screen.queryByTestId('chat-message-menu-trigger')).toBeNull();
  });
});

describe('copying a reply', () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  beforeEach(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } }));
  const lastCopy = () => {
    const buttons = screen.getAllByTestId('chat-message-copy');
    return buttons[buttons.length - 1]!;
  };
  const copyReply = async () => {
    fireEvent.click(lastCopy());
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    return writeText.mock.lastCall![0] as string;
  };

  it('takes the whole answer when it spans messages', async () => {
    show([
      prompt('Hi'),
      assistant([bash('b', 'ls'), text('First 🛠️ half.')], 'a1', { stamps: stamps('user', ['work', 'answer']) }),
      system('s', { isCompacted: true, turn: stamp('user', 'marker') }),
      assistant([text('Second half é.')], 'a2', { stamps: stamps('user', ['answer']) }),
    ]);
    expect(await copyReply()).toBe('First 🛠️ half.\n\nSecond half é.');
    await waitFor(() => expect(lastCopy()).toHaveAttribute('data-copied', 'true'));
  });

  it('leaves out the lines between steps', async () => {
    show([
      prompt('Hi'),
      assistant([text('Looking'), bash('b', 'ls'), text('Done')], 'a1', {
        stamps: stamps('user', ['work', 'work', 'answer']),
      }),
    ]);
    expect(await copyReply()).toBe('Done');
  });

  it('takes the viewer’s own message as it is', async () => {
    show([user('Hi there'), assistant([text('Done')])]);
    fireEvent.click(screen.getAllByTestId('chat-message-copy')[0]!);
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith('Hi there'));
  });

  it('is not offered while the turn runs', () => {
    show([user('Hi'), assistant([text('Wor')], 'a', { running: true })]);
    expect(screen.getAllByTestId('chat-message-copy')).toHaveLength(1);
  });
});

describe('footers and times', () => {
  it('gives each message one footer with its time, and the turn only one', () => {
    show([
      user('Hi'),
      assistant([bash('b', 'ls')], 'a1'),
      system('s', { isCompacted: true }),
      assistant([text('Done')], 'a2'),
    ]);
    expect(screen.getAllByTestId('chat-message-footer')).toHaveLength(2);
    expect(screen.getAllByTestId('chat-message-timestamp')).toHaveLength(2);
  });

  it('keeps Thinking below settled commands and shows the assistant clock only once the turn ends', async () => {
    const parts = [text('Checking the project.'), bash('a', 'ls'), bash('b', 'git status')];
    const messages = (running: boolean) => [
      prompt('Check the project'),
      assistant(parts, 'a', { running, stamps: stamps('user', ['work', 'work', 'work']) }),
    ];
    const view = show(messages(true), { isRunning: true, scroll: plainList() });
    const reply = () => within(screen.getByTestId('chat-assistant-message'));
    const group = reply().getByRole('button', { name: /Ran 2 commands/ });
    expect(screen.getByTestId('chat-turn-progress')).toHaveAttribute('data-phase', 'hidden');
    const thinking = await screen.findByText('Thinking', {}, { timeout: 2500 });
    expect(group.compareDocumentPosition(thinking) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(group).not.toContainElement(thinking);
    expect(reply().queryByTestId('chat-message-timestamp')).toBeNull();

    view.update(messages(false), { isRunning: false });
    expect(screen.queryByTestId('chat-turn-progress')).toBeNull();
    expect(reply().getAllByTestId('chat-message-timestamp')).toHaveLength(1);
  });

  it('uses the last running command group’s row for Thinking after it settles', async () => {
    const messages = (active: boolean) => [
      prompt('Check the project'),
      assistant([bash('a', 'ls'), bash('b', 'git status', active ? running : {})], 'a', {
        running: true,
        stamps: stamps('user', ['work', 'work']),
      }),
    ];
    const view = show(messages(true), { isRunning: true, scroll: plainList() });
    const row = screen.getByRole('button', { name: /Running git status/ }).closest('[data-work-turn]')!;
    view.update(messages(false));
    expect(within(row as HTMLElement).getByRole('button', { name: /Ran 2 commands/ })).toBeVisible();

    const thinking = await screen.findByText('Thinking', {}, { timeout: 2500 });
    expect(row).toContainElement(thinking);
    expect(screen.queryByRole('button', { name: /Ran 2 commands/ })).toBeNull();

    view.update([...messages(false), assistant([text('Done')], 'answer', { running: true })]);
    expect(screen.getByRole('button', { name: /Ran 2 commands/ })).toBeVisible();
  });

  it('marks the time where the conversation starts', () => {
    show([user('Hi'), assistant([text('Hello')])]);
    expect(screen.getAllByTestId('chat-time-marker')).toHaveLength(1);
  });
});
