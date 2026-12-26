import { beforeEach, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useUiPrefs } from '@/store/ui-prefs';
import { ChatPane } from '../ChatPane';

beforeEach(() => {
  localStorage.clear();
  useUiPrefs.setState(useUiPrefs.getInitialState(), true);
});

import { group, pick } from '../../shared/select-test';

it('explains how to send immediately or queue', () => {
  render(<ChatPane />);
  expect(group('Enter while running')).toHaveAccessibleDescription(/Alt\+Enter adds/);
  fireEvent.click(pick('Enter while running', 'Send now'));
  expect(useUiPrefs.getState().enterWhileRunning).toBe('steer');
  expect(group('Enter while running')).toHaveAccessibleDescription(/Alt\+Enter waits/);
});
it('changes running and finished steps together', () => {
  render(<ChatPane />);
  for (const [option, running, finished] of [
    ['Always', true, 'open'],
    ['While running', true, 'fold'],
    ['On click', false, 'fold'],
  ] as const) {
    fireEvent.click(pick('Show the agent’s steps', option));
    expect(useUiPrefs.getState()).toMatchObject({ showRunningSteps: running, finishedWork: finished });
  }
});
it('keeps a custom history size until a preset is selected', () => {
  useUiPrefs.setState({ historyTurns: 17 });
  render(<ChatPane />);
  expect(group('Turns to load at a time')).toHaveTextContent('17 turns');
  fireEvent.click(pick('Turns to load at a time', '20 turns'));
  expect(useUiPrefs.getState().historyTurns).toBe(20);
});
it.each([
  ['switch', 'Mentions and commands as chips', 'chipComposer', true],
  ['switch', 'Show files in the chat', 'showMentionedFiles', true],
  ['switch', 'New chat scrolling', 'transcriptScroller', 'shadcn'],
] as const)('saves the %s "%s" as %s: %s', (role, name, pref, value) => {
  render(<ChatPane />);
  const control = screen.getByRole(role, { name });
  const before = control.ariaChecked;
  fireEvent.click(control);
  expect(useUiPrefs.getState()[pref]).toBe(value);
  expect(control.ariaChecked).not.toBe(before);
});
