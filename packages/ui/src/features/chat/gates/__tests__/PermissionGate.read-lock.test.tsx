/**
 * G2: nothing is allowed unread. While the end of what a request asks to allow
 * has not been in view, the answers that allow it are locked and a pinned
 * button offers the rest.
 *
 * The slot shows 300 px: 50 of head, the parts, and at its end 44 of answers
 * with 40 more while "Show the rest" is there.
 */
import { expect, it } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import {
  arm,
  click,
  enter,
  FREE,
  gate,
  layout,
  locked,
  LOCKED,
  option,
  OPTIONS,
  press,
  reply,
  resize,
  rule,
  scrollTo,
  show,
  showRest,
  slot,
} from './gate-fixture';

const COMMAND = `echo ${'a'.repeat(1700)}; rm -rf ~`;
const SAVED = 'Show the rest of what “Always allow” saves';
const commandPart = () => screen.getByTestId('chat-permission-command').closest('[data-allowed-part]')!;

it('explains the lock below Allow once so the rest of the command stays reachable', async () => {
  layout.parts = { tool: 400 };
  show(gate({ command: COMMAND }));
  await act(async () => option('allow-once').focus());
  const tooltip = screen.getByRole('tooltip');
  expect(tooltip).toHaveTextContent('Read the command to the end first');
  expect(tooltip.closest('[data-side]')).toHaveAttribute('data-side', 'bottom');
});

it('locks every answer that may allow, for the pointer and the keyboard, and leaves Reject live', () => {
  layout.parts = { tool: 400 };
  const options = [...OPTIONS, { optionId: 'new', name: 'New', kind: 'allow_for_a_day' as never }];
  show(gate({ command: COMMAND }, { options }));

  expect(showRest()).toHaveAccessibleName('Show the rest of the command');
  for (const id of ['allow-once', 'allow-always', 'new']) {
    expect(option(id)).toHaveAttribute('aria-disabled', 'true');
    expect(option(id)).toHaveAccessibleDescription('Read the command to the end first');
    press(option(id));
    enter(option(id));
    // Still in the tab order, so a screen reader can reach it and hear why.
    expect(option(id)).toHaveFocus();
  }
  expect(reply).not.toHaveBeenCalled();

  expect(option('reject-once')).not.toHaveAttribute('aria-disabled');
  expect(option('reject-once')).not.toHaveAccessibleDescription();
  press(option('reject-once'));
  expect(reply).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ behavior: 'deny' }), 'reject-once');
});

it.each([
  ['a pixel past where the answers start, which counts as shown', 207, false],
  ['further behind the answers', 208, true],
])('a request that ends %s', (_where, height, isLocked) => {
  layout.parts = { tool: height };
  show(gate({ command: COMMAND }));

  expect(locked()).toEqual([isLocked, isLocked]);
  expect(showRest() !== null).toBe(isLocked);
});

it.each([
  ['a pixel above the slot counts as shown', 439, SAVED],
  ['further up was jumped over, not shown', 440, 'Show the rest of the command'],
])('a last line %s', (_where, top, rest) => {
  layout.parts = { tool: 400, grants: 900 };
  show(gate({ command: COMMAND }, { suggestions: [rule('a')] }));

  scrollTo(top);

  expect(showRest()).toHaveAccessibleName(rest);
});

it('"Show the rest" scrolls to the end, unlocks, and hands the keyboard to what it showed', () => {
  layout.parts = { tool: 400 };
  show(gate({ command: COMMAND }));

  enter(showRest()!);

  expect(slot().scrollTop).toBe(450 - 216);
  expect(locked()).toEqual(FREE);
  expect(option('allow-once')).not.toHaveAccessibleDescription();
  expect(showRest()).toBeNull();
  expect(commandPart()).toHaveFocus();
  fireEvent.keyUp(commandPart(), { key: 'Enter' });
  enter(option('allow-once'));
  expect(reply).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ behavior: 'allow' }), 'allow-once');
});

it.each([
  ['hands on the focus of the button it removes', () => showRest()!, commandPart],
  ['leaves any other focus alone', () => option('reject-once'), () => option('reject-once')],
])('scrolling to the end unlocks, and %s', (_focus, before, after) => {
  layout.parts = { tool: 400 };
  show(gate({ command: COMMAND }));
  before().focus();

  scrollTo(200);
  expect(locked()).toEqual(LOCKED);
  scrollTo(450 - 216);

  expect(locked()).toEqual(FREE);
  expect(showRest()).toBeNull();
  expect(after()).toHaveFocus();
});

it.each([
  ['window', () => ((layout.cap = 900), fireEvent(window, new Event('resize')))],
  ['slot', () => ((layout.cap = 900), resize(slot()))],
  ['part', () => ((layout.parts = { tool: 140 }), resize(commandPart()))],
])('a resized %s can show the end, and what was shown never locks again', (_what, grow) => {
  layout.parts = { tool: 400 };
  show(gate({ command: COMMAND }));
  expect(locked()).toEqual(LOCKED);

  grow();
  expect(locked()).toEqual(FREE);

  layout.cap = 120;
  resize();
  scrollTo(0);
  expect(locked()).toEqual(FREE);
  expect(showRest()).toBeNull();
});

it('locks again for a longer text, and for the next request, which starts at its top', () => {
  const { next } = show(gate({ command: 'ls' }));
  expect(locked()).toEqual(FREE);

  layout.parts = { tool: 600 };
  next(gate({ command: COMMAND }));
  expect(locked()).toEqual(LOCKED);
  press(showRest()!);
  expect(slot().scrollTop).toBeGreaterThan(0);
  press(option('allow-once'));

  // The same command, asked again.
  next(gate({ command: COMMAND }, { id: 'r2' }));
  arm();
  expect(slot().scrollTop).toBe(0);
  expect(locked()).toEqual(LOCKED);
  press(option('allow-once'));
  expect(reply).toHaveBeenCalledTimes(1);
});

it.each([
  ['tool', 'a request without a command', gate({ id: 7 }, { toolName: 'mcp__x' }), 'Show the rest of the request'],
  ['details', 'Details, once open', gate({ content: 'x' }), 'Show the rest of the details'],
  ['grants', 'what “Always allow” saves', gate({ command: 'ls', timeout: 9 }, { suggestions: [rule('a')] }), SAVED],
])('the %s part counts: %s', (part, _what, front, name) => {
  layout.parts = { [part]: 800 };
  show(front);
  click('chat-permission-details-toggle');

  expect(locked()).toEqual(LOCKED);
  expect(showRest()).toHaveAccessibleName(name);
  press(showRest()!);
  expect(locked()).toEqual(FREE);
});

it('shows one end per press, and the second click of a double-click is no press', () => {
  layout.parts = { tool: 900, grants: 900 };
  show(gate({ command: COMMAND }, { suggestions: [rule('a')] }));

  press(showRest()!);
  press(showRest()!, 2);
  expect(showRest()).toHaveAccessibleName(SAVED);
  expect(locked()).toEqual(LOCKED);

  press(showRest()!);
  expect(locked()).toEqual(FREE);
});

it('counts rules that scroll inside the card only once their own list is at its end', () => {
  // The end lies 40 px under the list's edge: over the answers' side of the card, but not on show.
  layout.parts = { grants: 100 };
  layout.inside = { grants: 140 };
  show(gate({ command: 'ls' }, { suggestions: [rule('a')] }));
  expect(locked()).toEqual(LOCKED);
  const list = screen.getByTestId('chat-permission-grants').querySelector('[data-allowed-part]')!;

  list.scrollTop = 20;
  fireEvent.scroll(list);
  expect(locked()).toEqual(LOCKED);

  press(showRest()!);
  expect(list.scrollTop).toBe(40);
  expect(slot().scrollTop).toBe(0);
  expect(locked()).toEqual(FREE);
});

it('brings rules that fit behind the command’s end into view with it', () => {
  layout.parts = { tool: 900, grants: 60 };
  show(gate({ command: COMMAND }, { suggestions: [rule('a')] }));

  press(showRest()!);

  expect(locked()).toEqual(FREE);
});

it('counts only what the chat shows of a card that scrolls with it', () => {
  layout.cap = 2000;
  layout.chat = 300;
  layout.parts = { tool: 400, grants: 400 };
  show(gate({ command: COMMAND }, { suggestions: [rule('a')] }), 0, undefined, true);
  const chat = slot().closest('[data-mf-chat-thread]')!;
  expect(locked()).toEqual(LOCKED);

  // Past the end of the command to the end of the card.
  chat.scrollTop = 700;
  fireEvent.scroll(chat);
  expect(showRest()).toHaveAccessibleName('Show the rest of the command');
  expect(locked()).toEqual(LOCKED);

  press(showRest()!);
  expect(chat.scrollTop).toBeLessThan(450);
  expect(locked()).toEqual(FREE);
});
