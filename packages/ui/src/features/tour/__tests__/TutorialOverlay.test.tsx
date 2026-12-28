import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useTutorialStore } from '@/store/tutorial';
import { TutorialOverlay, clampLabelLeft } from '../TutorialOverlay';

const state = vi.hoisted(() => ({
  listeners: new Set<() => void>(),
  count: 0,
  thread: { isRunning: false, messages: [] as unknown[] },
  threadListItem: { id: 's' },
}));
vi.mock('@assistant-ui/react', async () => {
  const { useSyncExternalStore } = await import('react');
  return {
    useAuiState: (read: (input: unknown) => unknown) =>
      useSyncExternalStore(
        (listener) => {
          state.listeners.add(listener);
          return () => state.listeners.delete(listener);
        },
        () => read(state),
      ),
  };
});
const publish = () =>
  act(() => {
    state.listeners.forEach((listener) => listener());
  });
vi.mock('../../chat/orchestration/use-session-items', () => ({
  useSessionItems: () => Array.from({ length: state.count }, (_, i) => ({ status: 'regular', remoteId: String(i) })),
}));

const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
beforeEach(() => {
  vi.useFakeTimers();
  useTutorialStore.setState({ completed: false });
  state.thread = { isRunning: false, messages: [] };
  state.count = 0;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(8, 8, 24, 24));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  localStorage.clear();
});
const app = (open = vi.fn()) => (
  <>
    <input />
    <button data-tut="workspace" onClick={open}>
      Workspace
    </button>
    <button data-tut="search">Search</button>
    <button data-tut="daemon">Account</button>
    <TutorialOverlay />
  </>
);

it('waits for a successful edit, keeps typing available and opens the actual workspace once', () => {
  const open = vi.fn();
  const view = render(app(open));
  const field = screen.getByRole('textbox');
  field.focus();
  const edit = (isError: boolean) => ({
    role: 'assistant',
    createdAt: new Date(),
    content: [{ type: 'tool-call', toolName: 'Edit', isError, result: 'done' }],
  });
  state.thread.messages = [edit(true)];
  publish();
  expect(screen.queryByRole('complementary')).toBeNull();
  state.thread.messages = [edit(false)];
  publish();
  advance(20);
  expect(field).toHaveFocus();
  fireEvent.click(screen.getByText('Open workspace'));
  expect(open).toHaveBeenCalledOnce();
  view.unmount();
  render(app());
  expect(screen.queryByRole('complementary')).toBeNull();
});

it('spaces tips apart and stops them permanently on request', () => {
  state.count = 10;
  state.thread.isRunning = true;
  const view = render(app());
  expect(screen.queryByRole('complementary')).toBeNull();
  advance(5000);
  advance(20);
  expect(screen.getByText('Open search')).toBeVisible();
  fireEvent.keyDown(document, { key: 'Escape' });
  advance(55000);
  expect(screen.queryByRole('complementary')).toBeNull();
  advance(5000);
  advance(20);
  expect(screen.getByText('Show workers')).toBeVisible();
  fireEvent.click(screen.getByText('No more tips'));
  view.unmount();
  render(app());
  advance(61000);
  expect(useTutorialStore.getState().completed).toBe(true);
  expect(screen.queryByRole('complementary')).toBeNull();
});

it('does not interrupt a short run or point at a missing anchor', () => {
  state.thread.isRunning = true;
  const view = render(app());
  advance(59000);
  state.thread.isRunning = false;
  publish();
  advance(5000);
  expect(screen.queryByRole('complementary')).toBeNull();
  state.count = 10;
  view.rerender(<TutorialOverlay />);
  advance(6000);
  expect(screen.queryByRole('complementary')).toBeNull();
});

it.each([
  [320, 312, 24],
  [200, 0, 8],
  [1440, 100, 100],
])('keeps tips within a %i px window', (width, left, expected) => {
  expect(clampLabelLeft(left, width)).toBe(expected);
});
