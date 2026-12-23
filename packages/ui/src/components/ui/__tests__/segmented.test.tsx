import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Segmented } from '../segmented';

it('is a labelled group with one chosen option, and reports a new choice once', async () => {
  const onChange = vi.fn();
  render(
    <Segmented
      options={[
        { id: 'preset', label: 'Preset' },
        { id: 'custom', label: 'Custom time' },
        { id: 'once', label: 'One-off' },
      ]}
      value="custom"
      onChange={onChange}
      label="Schedule mode"
    />,
  );

  expect(screen.getByRole('radiogroup', { name: 'Schedule mode' })).toHaveTextContent('PresetCustom timeOne-off');
  expect(screen.getByRole('radio', { checked: true })).toHaveTextContent('Custom time');

  await userEvent.click(screen.getByRole('radio', { name: 'Custom time' }));
  expect(onChange).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('radio', { name: 'One-off' }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith('once');
});
