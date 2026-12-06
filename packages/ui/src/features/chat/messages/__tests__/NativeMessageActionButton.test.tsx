import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { NativeMessageActionButton } from '../NativeMessageActionButton';

const { replyText } = vi.hoisted(() => ({ replyText: vi.fn() }));

vi.mock('../use-reply-text', () => ({
  useReplyText: () => replyText,
}));

afterEach(() => vi.useRealTimers());

function setup(markdown = 'First **answer**\n\nSecond answer') {
  replyText.mockReturnValue(markdown);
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

it('copies tables as tab-separated rows and preserves ordered list numbering', () => {
  const markdown = [
    '| Name | Value |',
    '| --- | --- |',
    '| Alpha | **One** |',
    '| Beta | Two |',
    '',
    '3. First',
    '4. Second',
    '',
    'Done.',
  ].join('\n');
  const { button, show } = setup(markdown);
  fireEvent.click(button);
  expect(show).toHaveBeenCalledExactlyOnceWith({
    text: 'Name\tValue\nAlpha\tOne\nBeta\tTwo\n\n3. First\n4. Second\nDone.',
    markdown,
    bookmark: undefined,
  });
});
