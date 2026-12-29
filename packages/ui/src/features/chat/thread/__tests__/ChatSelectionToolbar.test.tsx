/**
 * The actions on a text selection inside a message. assistant-ui's `Root` shows them behind its own selection
 * listener (composer-advanced.spec.ts covers it); here it draws its children at once.
 */
import type { ReactNode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const f = vi.hoisted(() => ({
  chatConfig: undefined as undefined | { projectId: string; id?: string },
  setText: vi.fn(),
  append: vi.fn(),
  openDraft: vi.fn(),
  openSide: vi.fn(),
}));
vi.mock('@/features/side-chat/use-open-side-chat', () => ({ useOpenSideChat: () => f.openSide }));
vi.mock('@assistant-ui/react', () => {
  const messages = [
    { id: 'm0', role: 'assistant' },
    { id: 'm1', role: 'user' },
  ];
  const getState = () => ({ text: 'draft text' });
  const composer = { __internal_getRuntime: () => ({ getState }), getState, setText: f.setText };
  return {
    useAui: () => ({ composer, thread: { getState: () => ({ messages }) } }),
    useAuiState: (select: (state: unknown) => unknown) =>
      select({ threadListItem: { id: 'thread-1', status: 'regular' }, threads: { mainThreadId: 'thread-1' } }),
    SelectionToolbarPrimitive: {
      Root: ({ children, style }: { children?: ReactNode; style?: object }) => (
        <div data-testid="toolbar" style={style}>
          {children}
        </div>
      ),
    },
  };
});
vi.mock('../../runtime/chat-extras', () => ({ useChatExtras: () => ({ state: { chatConfig: f.chatConfig } }) }));
vi.mock('../../composer/segments/segment-store', () => ({
  useComposerSegments: (select: (state: unknown) => unknown) => select({ append: f.append }),
}));
vi.mock('@/features/sessions/new-thread/use-open-new-thread-draft', () => ({
  useOpenNewThreadDraft: () => f.openDraft,
}));

import { ConversationVisibility } from '../../runtime/conversation-visibility';
import { ChatSelectionToolbar } from '../ChatSelectionToolbar';

const select = (id: string) => window.getSelection()!.selectAllChildren(document.getElementById(id)!);
beforeEach(() => {
  vi.clearAllMocks();
  f.chatConfig = { projectId: 'proj-1' };
  document.body.innerHTML = '<div id="chat" data-message-id="m1"><p id="in">quoted text</p></div><p id="out">other</p>';
});
afterEach(() => vi.unstubAllGlobals());

it('offers Quote then New session, neither of which takes the selection away when pressed', () => {
  render(<ChatSelectionToolbar />);
  const buttons = screen.getAllByRole('button');
  expect(buttons.map((button) => button.textContent)).toEqual(['Quote', 'New session']);
  for (const button of buttons) expect(fireEvent.mouseDown(button)).toBe(false);
});

it('leaves the screen with its tab, and is back with it while the text is still selected', () => {
  const tab = (shown: boolean) => (
    <ConversationVisibility.Provider value={shown}>
      <ChatSelectionToolbar />
    </ConversationVisibility.Provider>
  );
  select('in');
  const { rerender } = render(tab(true));
  expect(screen.getByTestId('toolbar')).toBeVisible();
  rerender(tab(false));
  expect(screen.getByTestId('toolbar')).not.toBeVisible();
  rerender(tab(true));
  expect(screen.getByTestId('toolbar')).toBeVisible();
});

it('opens a side chat with selected text without changing the main draft', () => {
  f.chatConfig = { id: 'chat', projectId: 'p' };
  select('in');
  render(<ChatSelectionToolbar />);
  fireEvent.click(screen.getByText('Side chat'));
  expect(f.openSide).toHaveBeenCalledWith('chat', false, 'quoted text', 'From the main chat');
  expect(f.setText).not.toHaveBeenCalled();
});
it.each([
  ['in', { quote: 'quoted text', liveText: 'draft text', source: 'From your message' }],
  ['out', { quote: 'other', liveText: 'draft text' }],
])('quotes the selection into the thread’s composition, with the message it is from (%s)', (id, segment) => {
  select(id);
  render(<ChatSelectionToolbar />);
  fireEvent.click(screen.getByTestId('chat-selection-quote'));
  expect(f.append).toHaveBeenCalledExactlyOnceWith('thread-1', segment);
  expect(f.setText).toHaveBeenCalledWith('');
  expect(window.getSelection()!.rangeCount).toBe(0);
});

it('starts a new session on the chat’s project with the selection, or only warns without a project', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  select('in');
  const { rerender } = render(<ChatSelectionToolbar />);
  const newSession = () => fireEvent.click(screen.getByTestId('chat-selection-new-session'));
  newSession();
  expect(f.openDraft).toHaveBeenCalledWith({ projectId: 'proj-1', prefill: 'quoted text' });
  expect(f.append).not.toHaveBeenCalled();
  f.chatConfig = undefined;
  rerender(<ChatSelectionToolbar key="no-project" />);
  newSession();
  expect(f.openDraft).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('[chat-selection-toolbar]'));
  warn.mockRestore();
});

it.each([
  ['drops the words a right-click on a file link selects', undefined, 'link', ''],
  ['drops them also in place of another selection', 'in', 'link', ''],
  ['keeps a selection made before it', 'link', 'link', 'a.ts'],
  ['keeps the words a right-click on prose selects', undefined, 'in', 'quoted text'],
])('%s', (_name, before, target, left) => {
  document.getElementById('chat')!.insertAdjacentHTML('beforeend', '<a id="link" data-file-path="a.ts">a.ts</a>');
  window.getSelection()!.removeAllRanges();
  render(<ChatSelectionToolbar />);
  if (before) select(before);
  const element = document.getElementById(target)!;
  fireEvent.mouseDown(element, { button: 2 });
  // The webview selects the words under the pointer before it asks for the menu.
  if (before !== target) select(target);
  fireEvent.contextMenu(element);
  expect(window.getSelection()!.toString()).toBe(left);
});

it('shows only over a selection that starts in its own chat (#359)', () => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  const scopeRef = { current: document.getElementById('chat') };
  render(<ChatSelectionToolbar scopeRef={scopeRef} />);
  const shows = () => screen.getByTestId('toolbar').style.display !== 'none';
  /** The selection settles on a mouse or key release, a frame later. */
  const settle = (id: string, event: string) =>
    act(() => {
      select(id);
      document.dispatchEvent(new Event(event));
      frames.splice(0).forEach((frame) => frame(0));
    });
  expect(shows()).toBe(false);
  settle('in', 'mouseup');
  expect(shows()).toBe(true);
  settle('out', 'mouseup');
  expect(shows()).toBe(false);
  settle('in', 'keyup');
  expect(shows()).toBe(true);
  act(() => {
    window.getSelection()!.removeAllRanges();
    document.dispatchEvent(new Event('selectionchange'));
  });
  expect(shows()).toBe(false);
});
