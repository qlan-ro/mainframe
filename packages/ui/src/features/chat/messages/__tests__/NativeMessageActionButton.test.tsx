import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { NativeMessageActionButton } from '../NativeMessageActionButton';

vi.mock('../use-reply-text', () => ({
  useReplyText: () => () => 'First **answer**\n\nSecond answer',
}));

afterEach(() => vi.useRealTimers());

function setup() {
  vi.useFakeTimers();
  const show = vi.fn();
  render(
    <div data-tr-message>
      <div className="aui-md">Expanded subagent output</div>
      <NativeMessageActionButton show={show} bookmark={undefined} />
    </div>,
  );
  return { show, button: screen.getByRole('button', { name: 'Message actions' }) };
}

function press(button: HTMLElement) {
  const pointer = new MouseEvent('pointerdown', { bubbles: true });
  Object.assign(pointer, { pointerType: 'touch', isPrimary: true });
  fireEvent(button, pointer);
}

it('opens once after a hold and copies both formats from the whole reply', () => {
  const { button, show } = setup();
  press(button);
  vi.advanceTimersByTime(500);
  fireEvent.pointerUp(button);
  fireEvent.click(button, { detail: 1 });
  expect(show).toHaveBeenCalledExactlyOnceWith({
    text: 'First answer\nSecond answer',
    markdown: 'First **answer**\n\nSecond answer',
    bookmark: undefined,
  });
});

it.each(['pointerCancel', 'pointerUp', 'pointerLeave'] as const)('cancels a hold on %s', (event) => {
  const { button, show } = setup();
  press(button);
  fireEvent[event](button);
  vi.advanceTimersByTime(500);
  expect(show).not.toHaveBeenCalled();
});

it('cancels the hold when the finger moves and supports a regular tap', () => {
  const { button, show } = setup();
  press(button);
  fireEvent(button, new MouseEvent('pointermove', { bubbles: true, clientX: 20 }));
  vi.advanceTimersByTime(500);
  expect(show).not.toHaveBeenCalled();
  press(button);
  fireEvent.pointerUp(button);
  fireEvent.click(button, { detail: 1 });
  expect(show).toHaveBeenCalledTimes(1);
});
