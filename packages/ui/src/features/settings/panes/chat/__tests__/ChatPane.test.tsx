import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { GENERAL_DEFAULTS } from '@qlan-ro/mainframe-types';
import { useSettingsStore } from '@/store/settings';
import { useUiPrefs } from '@/store/ui-prefs';
import { ChatPane } from '../ChatPane';

const update = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/settings', () => ({ updateGeneralSettings: update }));

beforeEach(() => {
  localStorage.clear();
  update.mockReset().mockResolvedValue(undefined);
  useSettingsStore.getState().loadGeneral(structuredClone(GENERAL_DEFAULTS));
  useUiPrefs.setState(useUiPrefs.getInitialState(), true);
});

it('sends on Enter from the queue unless the user picks Steer, and explains the choice', () => {
  render(<ChatPane port={9999} />);
  const queue = screen.getByRole('radio', { name: 'Queue' });
  const steer = screen.getByRole('radio', { name: 'Steer' });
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
  ['radio', 'shadcn Message Scroller', 'transcriptScroller', 'shadcn'],
] as const)('saves the %s "%s" as %s: %s', (role, name, pref, value) => {
  render(<ChatPane port={9999} />);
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
  render(<ChatPane port={9999} />);
  const field = screen.getByLabelText('Turns to load at a time');
  for (const commit of [() => fireEvent.blur(field), () => fireEvent.keyDown(field, { key: 'Enter' })]) {
    act(() => useUiPrefs.getState().setHistoryTurns(10));
    fireEvent.change(field, { target: { value: typed } });
    commit();
    expect(useUiPrefs.getState().historyTurns).toBe(saved);
    expect(field).toHaveValue(saved);
  }
});

it('keeps the HTML files setting on the daemon', async () => {
  render(<ChatPane port={9999} />);
  const toggle = screen.getByRole('switch', { name: 'Show HTML files in the chat (preview)' });
  expect(toggle).not.toBeChecked();
  await act(async () => fireEvent.click(toggle));
  expect(update).toHaveBeenCalledExactlyOnceWith(9999, { autoHtmlPreviews: true });
  expect(toggle).toBeChecked();
});
