import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import React from 'react';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { Search: Icon, ChevronUp: Icon, ChevronDown: Icon, X: Icon };
});
vi.mock('react-native-reanimated', () => {
  const AnimatedView = ({ testID, children }: { testID?: string; children?: React.ReactNode }) =>
    React.createElement('div', { 'data-testid': testID }, children);
  return {
    default: { View: AnimatedView },
    useSharedValue: (v: number) => ({ value: v }),
    useAnimatedStyle: (fn: () => unknown) => fn(),
    withTiming: (v: number) => v,
    withRepeat: (v: number) => v,
    Easing: { linear: (v: number) => v },
  };
});

import { ChatFindBar } from '../ChatFindBar';
import type { ChatFind } from '../../../hooks/useChatFind';

function findState(overrides: Partial<ChatFind> = {}): ChatFind {
  return {
    isOpen: true,
    query: 'needle',
    searching: false,
    failed: false,
    opening: false,
    total: 57,
    truncated: false,
    position: 57,
    jumpTo: undefined,
    highlightId: undefined,
    highlightItemId: undefined,
    open: vi.fn(),
    close: vi.fn(),
    setQuery: vi.fn(),
    next: vi.fn(),
    previous: vi.fn(),
    ...overrides,
  };
}

describe('ChatFindBar', () => {
  it('reads the whole-chat count as position/total', () => {
    const { getByTestId } = render(<ChatFindBar find={findState()} />);
    expect(getByTestId('chat-find-count').textContent).toBe('57/57');
  });

  it('reads 0/0 for a query with no match', () => {
    const { getByTestId } = render(<ChatFindBar find={findState({ total: 0, position: 0 })} />);
    expect(getByTestId('chat-find-count').textContent).toBe('0/0');
  });

  it('shows no count while searching or before typing', () => {
    const searching = render(<ChatFindBar find={findState({ searching: true })} />);
    expect(searching.getByTestId('chat-find-count').textContent).toBe('');
    expect(searching.getByTestId('chat-find-busy')).toBeTruthy();
    const empty = render(<ChatFindBar find={findState({ query: '', total: 0, position: 0 })} />);
    expect(empty.getAllByTestId('chat-find-count').at(-1)!.textContent).toBe('');
  });

  it('steps and closes through its buttons', () => {
    const find = findState();
    const { getByTestId } = render(<ChatFindBar find={find} />);

    fireEvent.click(getByTestId('chat-find-previous'));
    fireEvent.click(getByTestId('chat-find-next'));
    fireEvent.click(getByTestId('chat-find-close'));

    expect(find.previous).toHaveBeenCalledTimes(1);
    expect(find.next).toHaveBeenCalledTimes(1);
    expect(find.close).toHaveBeenCalledTimes(1);
  });

  it('sends typing to the query', () => {
    const find = findState({ query: '' });
    const { getByTestId } = render(<ChatFindBar find={find} />);

    fireEvent.change(getByTestId('chat-find-input'), { target: { value: 'abc' } });

    expect(find.setQuery).toHaveBeenCalledWith('abc');
  });

  it('disables stepping with no match', () => {
    const { getByTestId } = render(<ChatFindBar find={findState({ total: 0, position: 0 })} />);
    expect((getByTestId('chat-find-next') as HTMLButtonElement).disabled).toBe(true);
  });

  it('says so while an earlier match is loading', () => {
    const { getByTestId } = render(<ChatFindBar find={findState({ opening: true })} />);
    expect(getByTestId('chat-find-status').textContent).toBe('Loading earlier messages…');
  });

  it('notes the cap when the daemon truncated the list', () => {
    const { getByTestId } = render(<ChatFindBar find={findState({ truncated: true, total: 2500, position: 2500 })} />);
    expect(getByTestId('chat-find-status').textContent).toBe('Stepping covers the 2000 newest matches');
    expect(getByTestId('chat-find-count').textContent).toBe('2500/2500');
  });

  it('reports a failure', () => {
    const { getByTestId } = render(<ChatFindBar find={findState({ failed: true })} />);
    expect(getByTestId('chat-find-status').textContent).toBe('Couldn’t search this chat');
  });
});
