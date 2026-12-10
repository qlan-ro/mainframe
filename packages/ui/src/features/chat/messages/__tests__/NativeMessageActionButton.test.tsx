import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NativeMessageActionButton } from '../NativeMessageActionButton';

const { replyText } = vi.hoisted(() => ({ replyText: vi.fn() }));
vi.mock('../use-reply-text', () => ({ useReplyText: () => replyText }));

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function setup(markdown = 'First **answer**\n\nSecond answer') {
  replyText.mockReturnValue(markdown);
  const show = vi.fn();
  render(<NativeMessageActionButton show={show} bookmark={undefined} />);
  return { show, button: screen.getByRole('button', { name: 'Message actions' }) };
}
const press = (button: HTMLElement) =>
  fireEvent(
    button,
    Object.assign(new MouseEvent('pointerdown', { bubbles: true }), { pointerType: 'touch', isPrimary: true }),
  );
const release = (button: HTMLElement) => {
  fireEvent.pointerUp(button);
  fireEvent.click(button, { detail: 1 });
};

it('opens once after a hold: the release that follows opens nothing', () => {
  const { button, show } = setup();
  press(button);
  vi.advanceTimersByTime(500);
  release(button);
  expect(show).toHaveBeenCalledTimes(1);
});

it.each([
  ['the touch is cancelled', new MouseEvent('pointercancel', { bubbles: true })],
  ['the finger lifts', new MouseEvent('pointerup', { bubbles: true })],
  ['the finger leaves', new MouseEvent('pointerout', { bubbles: true })],
  ['the finger moves', new MouseEvent('pointermove', { bubbles: true, clientX: 20 })],
])('opens nothing by a hold when %s, and opens by the tap after it', (_when, event) => {
  const { button, show } = setup();
  press(button);
  fireEvent(button, event);
  vi.advanceTimersByTime(500);
  expect(show).not.toHaveBeenCalled();
  press(button);
  release(button);
  expect(show).toHaveBeenCalledTimes(1);
});

it.each([
  ['paragraphs', 'First **answer**\n\nSecond answer', 'First answer\nSecond answer'],
  [
    'tables as tab-separated rows, and lists with their own numbers',
    '| Name | Value |\n| --- | --- |\n| Alpha | **One** |\n| Beta | Two |\n\n3. First\n4. Second\n\nDone.',
    'Name\tValue\nAlpha\tOne\nBeta\tTwo\n\n3. First\n4. Second\nDone.',
  ],
])('offers the whole reply as Markdown and as plain text: %s', (_what, markdown, text) => {
  const { button, show } = setup(markdown);
  fireEvent.click(button);
  expect(show).toHaveBeenCalledExactlyOnceWith({ text, markdown, bookmark: undefined });
});
