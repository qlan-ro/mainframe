/**
 * One press never answers two requests. The queue moves on the moment a gate is
 * answered, so the next one, which may belong to another chat, appears under
 * the same pointer: the second press of a double-click must not reach it.
 */
import { expect, it, vi } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import type { ReplyFn } from '../gate-types';
import { enter, gate, option, press, reply, show } from './gate-fixture';

const { keyDown, keyUp } = fireEvent;
const taskReply = vi.fn<ReplyFn>();
const allow = () => option('allow-once');
const assistiveClick = () => fireEvent.click(allow(), { detail: 0 });
const inert = () => screen.getByTestId('chat-gate-guard').hasAttribute('inert');
const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));

/** Seven more presses, too close together for a gate to arm, and all but the last moment of the wait after them. */
function burst(pressAgain: (count: number) => void) {
  for (let count = 2; count <= 8; count++) {
    pass(100);
    pressAgain(count);
  }
  pass(499);
}

/** Answers the session's own gate; a task's, with the same request id, is up in its place. */
function answerOwn(answer: (element: HTMLElement) => void) {
  taskReply.mockReset().mockResolvedValue(undefined);
  const { next } = show(gate({ command: 'own' }));
  answer(allow());
  expect(reply).toHaveBeenCalledTimes(1);
  next(gate({ command: 'task' }, { chatId: 'task-chat', reply: taskReply }));
  expect(screen.getByTestId('chat-permission-command')).toHaveTextContent('task');
}

it.each<[string, (element: HTMLElement) => void, number, () => void]>([
  ['the second press of a double-click', press, 0, () => press(allow(), 2)],
  ['a press just before it arms', press, 499, () => press(allow())],
  ['the second click of a slow double-click', press, 600, () => press(allow(), 2)],
  [
    'a burst of clicks, however long',
    press,
    0,
    () => {
      burst((count) => press(allow(), count));
      press(allow(), 9);
    },
  ],
  [
    'the release of a pointer that went down before it was up',
    press,
    5_000,
    () => {
      fireEvent.pointerUp(allow());
      fireEvent.click(allow(), { detail: 1 });
    },
  ],
  ['a second Enter right after the first', enter, 0, () => enter(allow())],
  [
    'a run of Enter presses elsewhere',
    enter,
    0,
    () => {
      burst(() => keyDown(document.body, { key: 'Enter' }));
      enter(allow());
    },
  ],
  [
    'an Enter still held',
    enter,
    5_000,
    () => {
      expect(keyDown(allow(), { key: 'Enter', repeat: true })).toBe(false);
      assistiveClick();
    },
  ],
  [
    'the release of a Space that went down elsewhere',
    press,
    500,
    () => {
      keyDown(document.body, { key: ' ' });
      expect(keyUp(allow(), { key: ' ' })).toBe(false);
      assistiveClick();
    },
  ],
])('the next gate is not answered by %s', (_what, answer, wait, attempt) => {
  answerOwn(answer);
  pass(wait);

  attempt();

  expect(taskReply).not.toHaveBeenCalled();
});

it.each<[string, () => void]>([
  ['a fresh press', () => press(allow())],
  [
    'a fresh press after the tail of a double-click',
    () => {
      press(allow(), 2);
      press(allow());
    },
  ],
  ['a fresh Enter', () => enter(allow())],
  [
    'Enter, though one typed in the composer never came up',
    () => {
      keyDown(document.body, { key: 'Enter' });
      enter(allow());
    },
  ],
  [
    'a screen reader after ⌘Enter, whose release macOS never reports',
    () => {
      keyDown(document.body, { key: 'Enter', metaKey: true });
      keyUp(document.body, { key: 'Meta' });
      pass(1);
      assistiveClick();
    },
  ],
  [
    'Space and Enter, though both and ⌘ never came up',
    () => {
      keyDown(document.body, { key: 'Enter', metaKey: true });
      keyDown(document.body, { key: ' ', metaKey: true });
      expect(keyDown(allow(), { key: ' ' })).toBe(true);
      expect(keyUp(allow(), { key: ' ' })).toBe(true);
      pass(1);
      enter(allow());
    },
  ],
  [
    'the release of a Space forgotten with ⌘',
    () => {
      keyDown(document.body, { key: ' ' });
      keyUp(document.body, { key: 'Meta' });
      expect(keyUp(allow(), { key: ' ' })).toBe(true);
      assistiveClick();
    },
  ],
  [
    'Space, though an Enter is stuck elsewhere',
    () => {
      keyDown(document.body, { key: 'Enter' });
      keyDown(allow(), { key: ' ' });
      expect(keyUp(allow(), { key: ' ' })).toBe(true);
      assistiveClick();
    },
  ],
])('once armed, the next gate is answered by %s', (_what, answer) => {
  answerOwn(press);
  pass(500);

  answer();

  expect(taskReply).toHaveBeenCalledTimes(1);
});

it('is inert until nothing has been pressed anywhere for half a second', () => {
  answerOwn(press);
  burst(() => fireEvent.pointerDown(document.body));
  expect(inert()).toBe(true);

  pass(1);
  expect(inert()).toBe(false);
});

it('sends one answer per gate, and takes another only when sending failed', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  reply.mockRejectedValueOnce(new Error('offline'));
  show(gate({}));

  press(allow());
  press(allow(), 2);
  expect(reply).toHaveBeenCalledTimes(1);

  await act(async () => {});
  press(allow());
  await act(async () => {});
  press(allow());
  expect(reply).toHaveBeenCalledTimes(2);
});
