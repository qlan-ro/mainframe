import { beforeEach, expect, it } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useUiPrefs } from '@/store/ui-prefs';
import { ChatPane } from '../ChatPane';

beforeEach(() => {
  localStorage.clear();
  useUiPrefs.setState(useUiPrefs.getInitialState(), true);
});

it('sends on Enter from the queue unless the user picks Steer, and explains the choice', () => {
  render(<ChatPane />);
  const queue = screen.getByRole('radio', { name: 'When the agent finishes' });
  const steer = screen.getByRole('radio', { name: 'Send now' });
  expect(queue).toBeChecked();
  expect(steer).not.toBeChecked();
  expect(
    screen.getByText('Enter sends when the agent finishes. Alt+Enter adds the message to the running turn instead.'),
  ).toBeInTheDocument();

  fireEvent.click(steer);
  expect(useUiPrefs.getState().enterWhileRunning).toBe('steer');
  expect(steer).toBeChecked();
  expect(
    screen.getByText(
      'Enter adds the message to the running turn without stopping it. Alt+Enter sends it when the agent finishes instead.',
    ),
  ).toBeInTheDocument();
});

it.each([
  ['switch', 'Mentions and commands as chips (preview)', 'chipComposer', true],
  ['switch', 'Show steps while a turn runs', 'showRunningSteps', true],
  ['switch', 'Show files in the chat (preview)', 'showMentionedFiles', true],
  ['radio', 'shadcn Message Scroller', 'transcriptScroller', 'shadcn'],
] as const)('saves the %s "%s" as %s: %s', (role, name, pref, value) => {
  render(<ChatPane />);
  const control = screen.getByRole(role, { name });
  const before = control.ariaChecked;
  fireEvent.click(control);
  expect(useUiPrefs.getState()[pref]).toBe(value);
  expect(control.ariaChecked).not.toBe(before);
});

it.each([
  ['a new count', '20', 20],
  ['a count over the maximum, clamped', '500', 50],
  ['a count under the minimum, clamped', '0', 2],
  ['the old count when cleared', '', 10],
])('saves %s of turns to load, on leaving the field or on Enter', (_name, typed, saved) => {
  render(<ChatPane />);
  const field = screen.getByLabelText('Turns to load at a time');
  for (const commit of [() => fireEvent.blur(field), () => fireEvent.keyDown(field, { key: 'Enter' })]) {
    act(() => useUiPrefs.getState().setHistoryTurns(10));
    fireEvent.change(field, { target: { value: typed } });
    commit();
    expect(useUiPrefs.getState().historyTurns).toBe(saved);
    expect(field).toHaveValue(saved);
  }
});
