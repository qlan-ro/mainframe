/** The find bar with the in-page search of the virtualized list, over the rows the DOM holds. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { ReadMoreBubble } from '../../messages/ReadMoreBubble';
import { FindBar } from '../FindBar';
import { useFindInChatStore } from '../find-in-chat-store';

vi.mock('../../runtime/chat-extras', () => ({ useChatExtrasSelector: () => undefined }));

const { transcriptScroller } = useUiPrefs.getInitialState();

/** A chat column with one user message per text, after a workspace chat that find has to leave alone. */
const chat = (messages: Record<string, string>) => (
  <>
    <div data-mf-chat-thread="">
      <div data-message-id="other">
        <div data-text-part="">hello</div>
      </div>
    </div>
    <div data-chat-column="">
      <div data-mf-chat-thread="">
        {Object.entries(messages).map(([id, text]) => (
          <div key={id} data-message-id={id}>
            <ReadMoreBubble>{text}</ReadMoreBubble>
          </div>
        ))}
      </div>
    </div>
    <FindBar />
  </>
);
const bar = () => screen.queryByTestId('find-bar');
const expectCount = (count: string) => waitFor(() => expect(bar()).toHaveTextContent(count));
const step = (direction: 'next' | 'prev') => fireEvent.click(screen.getByTestId(`thread-find-${direction}`));

async function search(messages: Record<string, string>, query: string) {
  const view = render(chat(messages));
  expect(bar()).toBeNull();
  act(() => useFindInChatStore.getState().open());
  expect(screen.getByTestId('thread-find-input')).toHaveFocus();
  await userEvent.keyboard(query);
  return view;
}

beforeEach(() => useUiPrefs.setState({ transcriptScroller: 'virtualized' }));
afterEach(() => {
  act(() => useFindInChatStore.getState().close());
  useUiPrefs.setState({ transcriptScroller });
});

it('counts the matches of the chat column as you type, steps around them and resets on Escape', async () => {
  await search({ m1: 'hello hello' }, 'hello');
  await expectCount('1 of 2');
  step('next');
  await expectCount('2 of 2');
  step('next');
  await expectCount('1 of 2');
  step('prev');
  await expectCount('2 of 2');

  // A new query drops the old matches at once, and Enter has nothing to step to.
  await userEvent.keyboard('x');
  expect(bar()).toHaveTextContent('No results in messages');
  await userEvent.keyboard('{Enter}{Shift>}{Enter}{/Shift}');
  expect(useFindInChatStore.getState().activeIndex).toBe(0);
  await userEvent.keyboard('{Backspace}');
  await expectCount('1 of 2');

  step('next');
  await userEvent.keyboard('{Escape}');
  expect(bar()).toBeNull();
  expect(useFindInChatStore.getState()).toMatchObject({ isOpen: false, query: '', matches: [], activeIndex: 0 });
});

it.each([
  { from: 'message', key: '{Escape}', to: 'message' },
  { from: 'transcript', key: '{Escape}', to: 'transcript' },
  { from: 'message', key: '{Tab}{Tab}{Tab}{Enter}', to: 'message' },
  { from: null, key: '{Escape}', to: 'message' },
])('closing with $key gives the keyboard to the $to when it came from the $from', async ({ from, key, to }) => {
  render(
    <>
      <textarea data-testid="message" data-mf-composer-input />
      <div data-testid="transcript" tabIndex={-1} />
      <FindBar />
    </>,
  );
  if (from) act(() => screen.getByTestId(from).focus());
  act(() => useFindInChatStore.getState().open());
  expect(screen.getByTestId('thread-find-input')).toHaveFocus();
  await userEvent.keyboard(key);
  expect(bar()).toBeNull();
  expect(screen.getByTestId(to)).toHaveFocus();
});

it('stays on the active match while messages stream in, and starts over once it is gone', async () => {
  const { rerender } = await search({ m1: 'hello hello' }, 'hello');
  await expectCount('1 of 2');
  step('next');
  rerender(chat({ m0: 'hello', m1: 'hello hello hello' }));
  await expectCount('3 of 4');
  rerender(chat({ m0: 'hello', m1: 'hello' }));
  await expectCount('1 of 2');
});
