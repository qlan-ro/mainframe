import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { TurnFixture, assistant, bash, text, user } from './fixtures';

let roots = 0;
beforeEach(() => {
  roots++;
  useUiPrefs.setState({ finishedWork: 'open' });
});

const thought = (value: string) => ({ type: 'reasoning', text: value }) as const;
const show = (words: string) =>
  render(
    <TurnFixture
      rootId={`thought-${roots}`}
      messages={[user('Hi'), assistant([thought(words), bash('b', 'ls'), text('Done.')], 'a')]}
    />,
  );

it('is a Trace row that stays collapsed until the viewer opens it', () => {
  show('Check the package managers first.');
  const toggle = screen.getByTestId('chat-thought-a-0-toggle');
  expect(toggle).toHaveAttribute('data-slot', 'trace-collapsible-trigger');
  expect(toggle.parentElement).toHaveAttribute('data-transcript-row-line');
  const workToggle = screen.getByTestId(/^chat-work-toggle-/);
  expect(workToggle.parentElement).toHaveAttribute('data-transcript-work-line');
  expect(toggle).toHaveAccessibleName(/^Thought/);
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByText('Check the package managers first.')).toBeNull();
  fireEvent.click(toggle);
  expect(screen.getByText('Check the package managers first.')).toBeVisible();
});
