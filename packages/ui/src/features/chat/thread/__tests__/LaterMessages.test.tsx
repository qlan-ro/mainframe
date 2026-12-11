import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { LaterMessages } from '../LaterMessages';
import { TranscriptScrollProvider } from '../transcript-scroll-context';

const f = vi.hoisted(() => ({
  detached: undefined as undefined | { hasAfter: boolean; loadingAfter: boolean },
  loadLater: vi.fn(async () => true),
}));
vi.mock('../../runtime/chat-extras', () => ({
  useChatExtras: () => ({ state: { historyWindow: { detached: f.detached } }, loadLater: f.loadLater }),
}));

const viewport = document.createElement('div');
let left = 0;
Object.defineProperties(viewport, {
  clientHeight: { value: 500 },
  scrollHeight: { value: 3000 },
  scrollTop: { get: () => 3000 - 500 - left },
});
const controller = {
  owned: true,
  viewportElement: { current: viewport },
  isFollowing: () => false,
  beginInteraction: () => () => undefined,
};
const show = (detached: typeof f.detached) => {
  f.detached = detached;
  render(
    <TranscriptScrollProvider value={controller}>
      <LaterMessages />
    </TranscriptScrollProvider>,
  );
};
beforeEach(() => f.loadLater.mockClear());

it('is absent at the live tail', () => {
  show(undefined);
  expect(screen.queryByTestId('chat-later-boundary')).toBeNull();
});

it.each([
  ['more', true, false, 'Later messages'],
  ['end', false, false, 'Back to latest'],
  ['loading', true, true, 'Loading later messages'],
])('says what is below a window around a jump target (%s)', (state, hasAfter, loadingAfter, text) => {
  show({ hasAfter, loadingAfter });
  const boundary = screen.getByTestId('chat-later-boundary');
  expect(boundary).toHaveAttribute('data-state', state);
  expect(boundary).toHaveTextContent(text);
  expect(screen.queryByTestId('chat-later-spinner') !== null).toBe(loadingAfter);
  const button = screen.queryByTestId('chat-load-later');
  if (button) fireEvent.click(button);
  expect(f.loadLater).toHaveBeenCalledTimes(loadingAfter ? 0 : 1);
});

const down = () => fireEvent.wheel(viewport, { deltaY: 40 });
const up = () => fireEvent.wheel(viewport, { deltaY: -40 });
const key = (name: string) => () => fireEvent.keyDown(viewport, { key: name });
it.each<[string, string, boolean, number, () => void, number]>([
  ['loads', 'downward input within a viewport of the bottom', true, 400, down, 1],
  ['loads', 'a key that scrolls down', true, 100, key('PageDown'), 1],
  ['does not load', 'downward input further up', true, 2000, down, 0],
  ['does not load', 'upward input', true, 100, up, 0],
  ['does not load', 'a key that scrolls up', true, 100, key('ArrowUp'), 0],
  ['loads', 'downward input at the very bottom of the last window', false, 0, down, 1],
  ['does not load', 'downward input short of the bottom of the last window', false, 300, down, 0],
])('%s on %s', (_, __, hasAfter, px, input, loads) => {
  left = px;
  show({ hasAfter, loadingAfter: false });
  input();
  expect(f.loadLater).toHaveBeenCalledTimes(loads);
});
