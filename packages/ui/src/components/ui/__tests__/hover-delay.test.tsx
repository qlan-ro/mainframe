import { act, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode, type ComponentProps } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { Button } from '../button';
import { Hint } from '../hint';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '../hover-card';
import { TooltipProvider } from '../tooltip';

afterEach(() => vi.useRealTimers());

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

it('opens a card without rendering unrelated actions and skips the delay on the next hint', async () => {
  vi.useFakeTimers();
  let renders = 0;
  function Action(props: ComponentProps<'button'>) {
    renders++;
    return <button {...props}>New</button>;
  }
  render(
    <TooltipProvider>
      <HoverCard>
        <HoverCardTrigger>Session</HoverCardTrigger>
        <HoverCardContent>Details</HoverCardContent>
      </HoverCard>
      <Hint label="Create file">
        <Action />
      </Hint>
    </TooltipProvider>,
  );
  const card = screen.getByText('Session');
  const mounted = renders;
  fireEvent.pointerOver(card, { pointerType: 'mouse' });
  await advance(500);
  expect(screen.getByText('Details')).toBeInTheDocument();
  expect(renders).toBe(mounted);
  fireEvent.pointerOut(card, { pointerType: 'mouse' });
  fireEvent.pointerMove(screen.getByText('New'), { pointerType: 'mouse' });
  await advance(0);
  expect(screen.getByRole('tooltip')).toHaveTextContent('Create file');
});

it('restores the delay on a disabled button after leaving the group', async () => {
  vi.useFakeTimers();
  render(
    <TooltipProvider>
      <Hint label="Create file">
        <button>New</button>
      </Hint>
      <Button disabledReason="Choose a project">Save</Button>
    </TooltipProvider>,
  );
  const first = screen.getByText('New');
  const save = screen.getByText('Save');
  fireEvent.focus(first);
  fireEvent.blur(first);
  fireEvent.pointerMove(save, { pointerType: 'mouse' });
  await advance(0);
  expect(screen.getByRole('tooltip')).toHaveTextContent('Choose a project');
  fireEvent.pointerLeave(save, { pointerType: 'mouse' });
  fireEvent.blur(save);
  await advance(600);
  fireEvent.pointerMove(save, { pointerType: 'mouse' });
  await advance(499);
  expect(screen.queryByRole('tooltip')).toBeNull();
  await advance(1);
  expect(screen.getByRole('tooltip')).toHaveTextContent('Choose a project');
});

it.each([
  ['point at', (button: HTMLElement) => fireEvent.pointerMove(button, { pointerType: 'mouse' })],
  ['focus', (button: HTMLElement) => act(() => button.focus())],
])('opens for the first %s when React mounts everything twice, and not again after it is left', async (_, reach) => {
  vi.useFakeTimers();
  render(
    <TooltipProvider>
      <Hint label="Create file">
        <button>New</button>
      </Hint>
    </TooltipProvider>,
    { wrapper: StrictMode },
  );
  const button = screen.getByText('New');
  reach(button);
  await advance(500);
  expect(screen.getByRole('tooltip')).toHaveTextContent('Create file');
  fireEvent.pointerDown(button);
  fireEvent.pointerLeave(button, { pointerType: 'mouse' });
  act(() => button.blur());
  await advance(1000);
  expect(screen.queryByRole('tooltip')).toBeNull();
});

it('leaves no timer behind when the page goes away with a tooltip open', async () => {
  vi.useFakeTimers();
  const { unmount } = render(
    <TooltipProvider skipDelayDuration={1234}>
      <Hint label="Create file">
        <button>New</button>
      </Hint>
    </TooltipProvider>,
    { wrapper: StrictMode },
  );
  act(() => screen.getByText('New').focus());
  expect(screen.getByRole('tooltip')).toBeInTheDocument();
  const started = vi.spyOn(globalThis, 'setTimeout');
  unmount();
  expect(started.mock.calls.filter(([, delay]) => delay === 1234)).toEqual([]);
});
