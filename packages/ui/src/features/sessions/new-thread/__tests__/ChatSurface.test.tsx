import { describe, it, expect, vi } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { ChatSurface, heldConversation, state, useFindInChatStore, useSideChatTab } from './chat-surface-fixture';

describe('ChatSurface conversation', () => {
  it('is its conversation to the focus, the chat’s id once a draft has one', () => {
    const { container, rerender } = render(<ChatSurface />);
    const shown = () => container.querySelector('[data-chat-column]')!.getAttribute('data-conversation');
    expect(shown()).toBe('__LOCALID_1');

    state.remoteId = 'chat-1';
    rerender(<ChatSurface key="sent" />);
    expect(shown()).toBe('chat-1');
    fireEvent.pointerDown(container.querySelector('[data-testid="session-panel-root"]')!);
    expect(heldConversation()).toBe('chat-1');
  });

  it('renders the first-run hero (no ChatThread) when there are no projects', () => {
    state.projects = [];
    state.listed = true;
    render(<ChatSurface />);
    expect(screen.getByTestId('empty-firstrun')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-thread')).toBeNull();
  });

  it('does not show the first-run hero once the draft is set to "No project" (todo #346)', () => {
    state.projects = [];
    state.listed = true;
    state.draftMap = new Map([['__LOCALID_1', { projectId: null, adapterId: 'claude' }]]);
    render(<ChatSurface />);

    expect(screen.queryByTestId('empty-firstrun')).toBeNull();
    expect(screen.getByTestId('chat-thread')).toBeInTheDocument();
    expect(screen.getByTestId('empty-welcome')).toBeInTheDocument();
  });

  it('does not show the first-run hero until the daemon has listed its projects', () => {
    state.projects = [];
    state.listed = false;
    render(<ChatSurface />);
    expect(screen.queryByTestId('empty-firstrun')).toBeNull();
    expect(screen.getByTestId('chat-thread')).toBeInTheDocument();
  });

  it('renders ChatThread with the welcome empty-state for a resolved draft', () => {
    render(<ChatSurface />);
    expect(screen.getByTestId('chat-thread')).toBeInTheDocument();
    expect(screen.getByTestId('empty-welcome')).toBeInTheDocument();
  });

  it('renders the welcome empty-state with no project for a projectless new local thread', () => {
    state.draftMap = new Map();
    state.filterProjectIds = new Set();
    state.initialization = { status: 'idle' };
    render(<ChatSurface />);

    expect(screen.getByTestId('chat-thread')).toBeInTheDocument();
    expect(screen.getByTestId('empty-welcome')).toBeInTheDocument();
    // No boot-settle picker and no dead end: the welcome screen owns the choice.
    expect(screen.queryByText('Initializing session…')).toBeNull();
    expect(screen.queryByTestId('empty-firstrun')).toBeNull();
  });

  it('renders a plain ChatThread (no empty-state) for a non-draft chat', () => {
    state.mainThreadId = 'chat-123';
    state.itemStatus = 'regular';
    state.messageCount = 4;
    render(<ChatSurface />);
    expect(screen.getByTestId('chat-thread')).toBeInTheDocument();
    expect(screen.queryByTestId('empty-welcome')).toBeNull();
  });

  it('follows the conversation’s side chat, by the daemon’s id for both the chat and its workspace', () => {
    state.mainThreadId = '__LOCALID_9';
    state.itemStatus = 'regular';
    state.messageCount = 4;
    state.chatId = 'chat-123';
    render(<ChatSurface />);

    expect(useSideChatTab).toHaveBeenLastCalledWith({ parentChatId: 'chat-123', sessionId: 'chat-123' });
  });

  it('is one conversation beside the panel, which docks as a sibling of the thread’s column', () => {
    state.mainThreadId = 'chat-123';
    state.itemStatus = 'regular';
    state.messageCount = 4;
    const { container } = render(<ChatSurface />);

    expect(screen.getAllByTestId('chat-thread')).toHaveLength(1);
    const column = container.querySelector('[data-chat-column]') as HTMLElement;
    expect([...column.children].some((el) => el === screen.getByTestId('session-panel-root'))).toBe(true);
  });

  it('closes the find bar when the active chat changes, e.g. to a new draft', () => {
    state.mainThreadId = 'chat-123';
    state.itemStatus = 'regular';
    state.messageCount = 4;
    const { rerender } = render(<ChatSurface />);
    act(() => {
      useFindInChatStore.getState().open();
      useFindInChatStore.getState().setQuery('needle');
    });

    // A re-render of the same chat keeps the user's search.
    rerender(<ChatSurface />);
    expect(useFindInChatStore.getState()).toMatchObject({ isOpen: true, query: 'needle' });

    state.mainThreadId = '__LOCALID_1';
    state.itemStatus = 'new';
    state.messageCount = 0;
    rerender(<ChatSurface />);
    expect(useFindInChatStore.getState()).toMatchObject({ isOpen: false, query: '' });
  });

  it('hides ChatThread and its composer while initialization is pending', () => {
    state.initialization = { status: 'initializing' };
    render(<ChatSurface />);

    expect(screen.getByText('Initializing session…')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-thread')).toBeNull();
  });

  it('hides ChatThread during the initial idle render for a project-filtered draft', () => {
    state.draftMap = new Map();
    state.filterProjectIds = new Set(['proj-a']);
    state.initialization = { status: 'idle' };
    render(<ChatSurface />);

    expect(screen.getByText('Initializing session…')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-thread')).toBeNull();
  });

  it('waits on a pending target instead of flashing choose-a-project on the no-pill path', () => {
    state.draftMap = new Map();
    state.filterProjectIds = new Set();
    state.pendingProjectId = 'proj-a';
    state.initialization = { status: 'idle' };
    render(<ChatSurface />);

    expect(screen.getByText('Initializing session…')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-thread')).toBeNull();
  });

  it('renders the welcome empty-state with no project when the scope names two or more projects', () => {
    state.draftMap = new Map();
    state.filterProjectIds = new Set(['proj-a', 'proj-b']);
    state.initialization = { status: 'idle' };
    render(<ChatSurface />);

    // A multi-project scope is ambiguous (soleProjectId returns null), so the
    // draft is treated the same as an unresolved one: no boot-settle wait.
    expect(screen.getByTestId('chat-thread')).toBeInTheDocument();
    expect(screen.getByTestId('empty-welcome')).toBeInTheDocument();
    expect(screen.queryByText('Initializing session…')).toBeNull();
  });

  it('hides ChatThread on error and retries the same initialization', async () => {
    const retry = vi.fn(async () => undefined);
    state.initialization = { status: 'error', retry };
    render(<ChatSurface />);

    expect(screen.queryByTestId('chat-thread')).toBeNull();
    await act(async () => screen.getByTestId('new-session-initialization-retry').click());
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
