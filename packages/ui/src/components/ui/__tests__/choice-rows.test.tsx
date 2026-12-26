import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SwitchRow } from '../switch';
import { ChoiceList } from '../radio-group';

it('toggles the named switch when its explanation is pressed', async () => {
  render(<SwitchRow label="Start in Plan Mode" description="Applies to new sessions." />);
  const control = screen.getByRole('switch', { name: 'Start in Plan Mode' });
  expect(control).toHaveAccessibleDescription('Applies to new sessions.');
  await userEvent.click(screen.getByText('Applies to new sessions.'));
  expect(control).toBeChecked();
  await userEvent.click(control);
  expect(control).not.toBeChecked();
});

it('says in place of the help why a switch was not saved, and lets the row be pressed again', async () => {
  const change = vi.fn();
  render(
    <SwitchRow
      label="Start in Plan Mode"
      description="Applies to new sessions."
      error="Not saved, still off"
      checked={false}
      onCheckedChange={change}
    />,
  );
  const control = screen.getByRole('switch', { name: 'Start in Plan Mode' });
  expect(control).toHaveAccessibleDescription('Not saved, still off');
  expect(screen.getByRole('alert')).toHaveTextContent('Not saved, still off');
  expect(screen.queryByText('Applies to new sessions.')).toBeNull();
  await userEvent.click(screen.getByText('Not saved, still off'));
  expect(change).toHaveBeenCalledExactlyOnceWith(true);
});

it('explains unselected choices and lets the keyboard select them', async () => {
  render(
    <ChoiceList
      label="Hand off"
      defaultValue="ask"
      options={[
        { id: 'ask', label: 'Ask first', description: 'Suggest a bot.' },
        { id: 'manual', label: 'Manual', description: 'Choose a bot yourself.' },
      ]}
    />,
  );
  const manual = screen.getByRole('radio', { name: 'Manual' });
  expect(manual).toHaveAccessibleDescription('Choose a bot yourself.');
  await userEvent.tab();
  await userEvent.keyboard('{ArrowDown>}');
  expect(await screen.findByRole('radio', { checked: true, name: 'Manual' })).toBe(manual);
  await userEvent.keyboard('{/ArrowDown}');
});
