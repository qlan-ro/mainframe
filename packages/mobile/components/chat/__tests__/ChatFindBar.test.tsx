import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { Keyboard } from 'react-native';
import { beforeEach, expect, it, vi } from 'vitest';
import type { TranscriptFindState } from '../embed/useTranscriptFind';

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }),
}));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('../../ui/spin', () => ({ Spin: () => <span>Searching</span> }));
import { ChatFindBar } from '../ChatFindBar';

const onQuery = vi.fn();
const onStep = vi.fn();
const onClose = vi.fn();
const idle: TranscriptFindState = {
  type: 'find-state',
  version: 1,
  chatId: 'garden',
  available: true,
  open: true,
  query: '',
  current: 0,
  total: 0,
  loading: false,
  truncated: false,
};

beforeEach(() => {
  onQuery.mockReset();
  onStep.mockReset();
  onClose.mockReset();
});

function Bar({ state }: { state: TranscriptFindState }) {
  const [query, setQuery] = useState('');
  const search = (value: string) => {
    setQuery(value);
    onQuery(value);
  };
  return <ChatFindBar state={state} query={query} onQuery={search} onStep={onStep} onClose={onClose} />;
}

const bar = (state: Partial<TranscriptFindState> = {}) => <Bar state={{ ...idle, ...state }} />;

it('searches as the user types and steps to the next match from the return key', () => {
  render(bar());
  const field = screen.getByLabelText('Find in chat');
  fireEvent.change(field, { target: { value: 'lantern' } });
  expect(onQuery).toHaveBeenLastCalledWith('lantern');
  const dismiss = vi.spyOn(Keyboard, 'dismiss');
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(onStep).toHaveBeenLastCalledWith('next');
  expect(dismiss).toHaveBeenCalledOnce();
});

it('shows the position and steps both ways once there are matches', () => {
  const view = render(bar({ query: 'lantern' }));
  fireEvent.change(screen.getByLabelText('Find in chat'), { target: { value: 'lantern' } });
  expect(screen.getByRole('button', { name: 'Previous match' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Next match' })).toBeDisabled();
  expect(screen.getByText('No results')).toBeTruthy();

  view.rerender(bar({ query: 'lantern', current: 2, total: 5 }));
  expect(screen.getByText('2 of 5')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Previous match' }));
  fireEvent.click(screen.getByRole('button', { name: 'Next match' }));
  expect(onStep.mock.calls).toEqual([['prev'], ['next']]);
});

it('clears the query and closes from Done', () => {
  render(bar());
  fireEvent.change(screen.getByLabelText('Find in chat'), { target: { value: 'lantern' } });
  fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
  expect(screen.getByLabelText('Find in chat')).toHaveValue('');
  expect(onQuery).toHaveBeenLastCalledWith('');
  expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(onClose).toHaveBeenCalledOnce();
});

it('explains a failed search and a capped match list', () => {
  const view = render(bar({ query: 'lantern', error: 'Search failed' }));
  fireEvent.change(screen.getByLabelText('Find in chat'), { target: { value: 'lantern' } });
  expect(screen.getByText('Search failed')).toBeTruthy();
  view.rerender(bar({ query: 'lantern', current: 1, total: 4000, truncated: true }));
  expect(screen.getByText('Stepping through the newest 2,000 matches')).toBeTruthy();
});

it('waits for the first answer without saying no results, and keeps stepping while a match loads', () => {
  const view = render(bar({ query: 'lantern', loading: true }));
  fireEvent.change(screen.getByLabelText('Find in chat'), { target: { value: 'lantern' } });
  expect(screen.getByText('Searching')).toBeTruthy();
  expect(screen.queryByText('No results')).toBeNull();

  view.rerender(bar({ query: 'lantern', loading: true, current: 3, total: 5 }));
  expect(screen.getByText('3 of 5')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Next match' })).toBeEnabled();
});
