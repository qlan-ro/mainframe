/** Who has the keyboard once a session's composer mounts. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Harness, settle } from './composer-field-harness';
import { render } from '@testing-library/react';
import { markReopening, takeTurn } from '@/features/sessions/navigation-turn';
import { findField } from './composer-field-driver';

let elsewhere: HTMLButtonElement;
beforeEach(() => {
  elsewhere = document.body.appendChild(document.createElement('button'));
  // jsdom focuses inert elements; a browser doesn't.
  const focus = HTMLElement.prototype.focus;
  vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options) {
    if (!this.closest('[inert]')) focus.call(this, options);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  elsewhere.remove();
});

async function mountsWithFocus(from: HTMLElement | null) {
  (document.activeElement as HTMLElement | null)?.blur();
  from?.focus();
  const { unmount } = render(<Harness />);
  const field = await findField();
  await settle();
  const focused = document.activeElement === field;
  field.focus();
  expect(field).toHaveFocus();
  unmount();
  return focused;
}

it('leaves the keyboard with what the person uses when the app reopens a session by itself, once', async () => {
  markReopening('thread-1');
  expect(await mountsWithFocus(elsewhere)).toBe(false);
  expect(await mountsWithFocus(elsewhere)).toBe(true);
});

it('takes the keyboard in a reopened session while nothing else has it', async () => {
  markReopening('thread-1');
  expect(await mountsWithFocus(null)).toBe(true);
});

it('takes the keyboard in the session a person picked meanwhile', async () => {
  markReopening('thread-1');
  takeTurn();
  expect(await mountsWithFocus(elsewhere)).toBe(true);
});
