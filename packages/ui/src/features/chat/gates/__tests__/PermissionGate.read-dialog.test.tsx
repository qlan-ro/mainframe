/** G2 where the slot cannot show an end: the text is read in a dialog, and only its end unlocks. */
import { expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { PermissionGate } from '../PermissionGate';
import { PermissionReadDialog } from '../PermissionReadDialog';
import { useShownToEnd } from '../use-shown-to-end';
import {
  arm,
  enter,
  FREE,
  gate,
  layout,
  locked,
  LOCKED,
  option,
  press,
  reply,
  resize,
  scrollTo,
  show,
  showRest,
} from './gate-fixture';

const COMMAND = Array.from({ length: 200 }, (_, i) => `step ${i}`).join('\n');
/** The pinned answers leave one pixel of the slot, so no end can show in it. */
const NO_ROOM = { cap: 96, answers: 95, button: 0, parts: { tool: 600 } };
const ROOM = { cap: 300, answers: 44 };

/** 200 px of scroller over `height()` px of text. */
function layOut(scroller: HTMLElement, height = () => 600) {
  const box = () => new DOMRect(0, 0, 600, 200);
  scroller.getBoundingClientRect = box;
  scroller.getClientRects = () => [box()] as unknown as DOMRectList;
  scroller.querySelector('pre')!.getBoundingClientRect = () => new DOMRect(0, -scroller.scrollTop, 600, height());
}
function scrollDialog(scroller: HTMLElement, top: number) {
  scroller.scrollTop = top;
  fireEvent.scroll(scroller);
}

it('without observers, unlocks when the end has been in view in the dialog, and Done goes back to the answers', () => {
  vi.stubGlobal('ResizeObserver', undefined);
  Object.assign(layout, NO_ROOM);
  show(gate({ command: COMMAND }));

  press(showRest()!);
  const scroller = screen.getByRole('region', { name: 'the command' });
  layOut(scroller);
  for (const top of [0, 700]) {
    scrollDialog(scroller, top);
    expect(locked()).toEqual(LOCKED);
    expect(screen.getByRole('button', { name: 'Done' })).toHaveAccessibleDescription('Scroll to the end first');
  }
  scrollDialog(scroller, 400);
  expect(locked()).toEqual(FREE);

  press(screen.getByRole('button', { name: 'Done' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  act(() => vi.runOnlyPendingTimers());
  expect(option('allow-once')).toHaveFocus();
});

it('takes the reader’s word where nothing is laid out', () => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 0, 0));
  show(gate({ command: 'ls' }));
  expect(locked()).toEqual(LOCKED);

  press(showRest()!);
  expect(locked()).toEqual(LOCKED);
  press(screen.getByRole('button', { name: "I've read it" }));

  expect(locked()).toEqual(FREE);
});

it('shows the text as it changes, and Escape goes back to the button, still locked', () => {
  Object.assign(layout, NO_ROOM);
  const { next } = show(gate({ command: 'ls' }));
  enter(showRest()!);

  next(gate({ command: COMMAND }));
  const dialog = screen.getByRole('dialog');
  expect(dialog.querySelector('pre')?.textContent).toBe(`Bash\n${COMMAND}`);

  fireEvent.keyDown(dialog, { key: 'Escape' });
  act(() => vi.runOnlyPendingTimers());
  expect(showRest()).toHaveFocus();
  expect(locked()).toEqual(LOCKED);
});

it.each([
  ['nothing', undefined, {}, 'chat-thread'],
  ['a request', gate({ command: 'ls' }, { id: 'r2' }), {}, 'chat-thread-gate-slot'],
  ['a locked request', gate({ command: COMMAND }, { id: 'r2' }), { tool: 600 }, 'chat-thread-gate-slot'],
  ['a plan', gate({ plan: 'Plan' }, { id: 'r2', toolName: 'ExitPlanMode' }), {}, 'chat-thread-gate-slot'],
])('when the request goes and %s follows, a key meant for the text answers nothing', async (_, front, parts, focus) => {
  Object.assign(layout, NO_ROOM);
  const { next } = show(gate({ command: COMMAND }));
  enter(showRest()!);
  expect(screen.getByRole('dialog')).toBeInTheDocument();

  Object.assign(layout, ROOM, { parts });
  next(front);
  await act(async () => vi.runAllTimersAsync());
  arm();

  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByTestId(focus)).toHaveFocus();
  for (const key of [' ', 'Enter']) {
    fireEvent.keyDown(document.activeElement!, { key });
    fireEvent.keyUp(document.activeElement!, { key });
  }
  expect(screen.getByTestId(focus)).toHaveFocus();
  expect(reply).not.toHaveBeenCalled();
});

it('a request shown in the place of another is locked for itself, and closes the other’s dialog', () => {
  const card = (id: string) => (
    <TooltipProvider>
      <div data-chat-gate data-testid="chat-thread-gate-slot">
        <PermissionGate entry={gate({ command: COMMAND }, { id }).entry} reply={reply} />
      </div>
    </TooltipProvider>
  );
  layout.parts = { tool: 400 };
  const { rerender } = render(card('r1'));
  press(showRest()!);
  expect(locked()).toEqual(FREE);
  scrollTo(0);

  rerender(card('r2'));
  expect(locked()).toEqual(LOCKED);

  Object.assign(layout, NO_ROOM);
  enter(showRest()!);
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  rerender(card('r3'));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(locked()).toEqual(LOCKED);
});

it.each(['scroller', 'text'])('measures again when the %s resizes, and when the text grows', (what) => {
  const [stale, onRead] = [vi.fn(), vi.fn()];
  const dialog = (text: string, read: () => void) => (
    <PermissionReadDialog
      part={{ id: 'grants', name: 'the rules', text }}
      onRead={read}
      onClose={vi.fn()}
      onRestoreFocus={vi.fn()}
    />
  );
  // Laid out with no height: there is an end to reach, so no "I've read it".
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([new DOMRect()] as unknown as DOMRectList);
  const { rerender } = render(dialog('rule', stale));
  const done = () => screen.getByRole('button', { name: 'Done' });
  expect(done()).toHaveAttribute('aria-disabled', 'true');

  const scroller = screen.getByRole('region', { name: 'the rules' });
  let height = 600;
  layOut(scroller, () => height);
  resize(scroller);
  expect(done()).toHaveAttribute('aria-disabled', 'true');

  rerender(dialog('rule', onRead));
  scroller.scrollTop = 400;
  resize(what === 'scroller' ? scroller : scroller.querySelector('pre')!);
  expect(done()).toBeEnabled();
  expect(onRead).toHaveBeenCalledTimes(1);

  height = 900;
  rerender(dialog('rule, and more', onRead));
  scrollDialog(scroller, 400);
  expect(done()).toHaveAttribute('aria-disabled', 'true');
  expect(onRead).toHaveBeenCalledTimes(1);
  scrollDialog(scroller, 700);
  expect(done()).toBeEnabled();
  expect(onRead).toHaveBeenCalledTimes(2);
  expect(stale).not.toHaveBeenCalled();
});

it('a confirmation counts only for the text it was given for', () => {
  const part = { id: 'tool', name: 'the command', text: 'old' };
  const gateRef = { current: document.createElement('div') };
  const { result, rerender } = renderHook(({ text }) => useShownToEnd(gateRef, 'r1', [{ ...part, text }]), {
    initialProps: { text: 'old' },
  });
  rerender({ text: 'new' });

  act(() => result.current.confirmRest(part));
  expect(result.current.locked).toBe(true);
  act(() => result.current.confirmRest({ ...part, text: 'new' }));
  expect(result.current.locked).toBe(false);
});
