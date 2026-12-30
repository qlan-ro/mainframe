/** A request that comes while the person writes, and the way to it and back without the mouse. */
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { focusMessageOrRequest } from '../../composer/focus-composer';
import { endWriting, noteText, noteTyping } from '../../composer/writing';
import { arm, gate, layout, option, press, reply, show, showRest, slot } from './gate-fixture';

const COMMAND = gate({ command: 'pnpm test' });
const line = () => screen.queryByTestId('chat-request-line');
const withBox = (chat: React.ReactNode) => (
  <div data-testid="chat-thread">
    {chat}
    <textarea data-mf-composer-input aria-label="Message" />
  </div>
);
const box = () => screen.getByRole('textbox', { name: 'Message' });
function write() {
  noteText('chat-1', true);
  noteTyping('chat-1');
}

afterEach(() => {
  cleanup();
  noteText('chat-1', false);
  endWriting();
});

it('comes as one line in the middle of a message, and Answer opens the card with its first answer focused', () => {
  write();
  show(COMMAND, 0, withBox);
  expect(line()).toHaveTextContent('Asks to run' + 'pnpm test');
  expect(screen.queryByTestId('chat-permission-gate')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Answer' }));
  arm();
  expect(line()).toBeNull();
  expect(option('allow-once')).toHaveFocus();
});

it('says on its line when a question goes on without an answer', () => {
  write();
  show(
    gate(
      { questions: [{ question: 'Which port?', options: [{ label: '80' }] }] },
      { toolName: 'AskUserQuestion', goesOnAt: 0 },
    ),
    0,
    withBox,
  );
  expect(line()).toHaveTextContent('Which port?');
  expect(screen.getByTestId('chat-request-line-clock')).toBeVisible();
});

it('opens whole once the message is sent', () => {
  write();
  show(COMMAND, 0, withBox);
  act(() => noteText('chat-1', false));
  expect(screen.getByTestId('chat-permission-gate')).toBeVisible();
});

it.each([
  ['the last key was over ten seconds ago', () => (write(), vi.advanceTimersByTime(10_001))],
  ['another chat is written in', () => (noteText('chat-2', true), noteTyping('chat-2'))],
])('comes whole when %s', (_when, before) => {
  before();
  show(COMMAND, 0, withBox);
  expect(line()).toBeNull();
  expect(screen.getByTestId('chat-permission-gate')).toBeVisible();
});

it('⌘L goes to the message, then to the request, where a number answers and gives the keyboard back', async () => {
  show(COMMAND, 0, withBox);
  act(focusMessageOrRequest);
  expect(box()).toHaveFocus();
  act(focusMessageOrRequest);
  expect(option('allow-once')).toHaveFocus();
  fireEvent.keyDown(option('allow-once'), { key: '3' });
  await act(async () => {});
  expect(reply).toHaveBeenCalledWith(expect.anything(), 'reject-once');
  // Held, the key would type into the message.
  expect(box()).not.toHaveFocus();
  fireEvent.keyUp(option('allow-once'), { key: '3' });
  expect(box()).toHaveFocus();
});

it('a number pressed in the open reader answers nothing', () => {
  Object.assign(layout, { cap: 96, answers: 95, button: 0, parts: { tool: 600 } });
  show(gate({ command: Array(200).fill('ls').join('\n') }), 0, withBox);
  press(showRest()!);
  // 3 is Reject, which no reading unlocks.
  fireEvent.keyDown(screen.getByRole('dialog'), { key: '3' });
  expect(reply).not.toHaveBeenCalled();
});

it('a number typed in the message answers nothing', () => {
  show(COMMAND, 0, withBox);
  fireEvent.keyDown(box(), { key: '1' });
  expect(reply).not.toHaveBeenCalled();
});

it('shows the numbers for the keyboard, and never changes the row while a press is on it', () => {
  show(COMMAND, 0, withBox);
  const numbered = () => slot().hasAttribute('data-gate-keys');
  const reject = option('reject-once');
  fireEvent.pointerDown(reject);
  act(() => reject.focus());
  expect(numbered()).toBe(false);
  fireEvent.pointerUp(reject);
  act(() => vi.runOnlyPendingTimers());
  expect(numbered()).toBe(false);

  act(() => option('allow-once').focus());
  expect(numbered()).toBe(true);
  // WebKit takes the focus off the request as the press begins.
  fireEvent.pointerDown(reject);
  act(() => option('allow-once').blur());
  expect(numbered()).toBe(true);
  fireEvent.pointerUp(reject);
  act(() => vi.runOnlyPendingTimers());
  expect(numbered()).toBe(false);
});
