import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { TurnFixture, assistant, bash, prompt, stamps, text } from './fixtures';

useUiPrefs.setState({ finishedWork: 'fold' });

it('keeps both answers visible across a hidden task notification while earlier work is folded', () => {
  render(
    <TurnFixture
      rootId="hidden-prompt-test"
      messages={[
        prompt('Check the project', 'u1', { facts: { durationMs: 6000 } }),
        assistant([bash('checks', 'ls'), text('The detailed answer')], 'first', {
          stamps: stamps('u1', ['work', 'answer']),
        }),
        // The background reply opens the turn's next part.
        assistant([text('The later reply')], 'second', {
          custom: { hiddenPromptEvent: 'Background task finished' },
          stamps: stamps('u1', ['answer'], { part: 1 }),
        }),
      ]}
    />,
  );
  expect(screen.getByRole('button', { name: /Worked for 6s/ })).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByText('The detailed answer')).toBeVisible();
  expect(screen.getByText('Background task finished')).toBeVisible();
  expect(screen.getAllByRole('button', { name: /Worked for/ })).toHaveLength(1);
  expect(screen.getByText('The later reply')).toBeVisible();
});
