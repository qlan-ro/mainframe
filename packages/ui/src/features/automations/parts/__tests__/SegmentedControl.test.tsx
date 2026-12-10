/** SegmentedControl — `SchedulePicker`'s one-of-N mode switch; its own suite covers what each mode implies. */
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SegmentedControl } from '../SegmentedControl';

it('renders a labelled tablist with one active option, and emits a pick exactly once', async () => {
  const onChange = vi.fn();
  render(
    <SegmentedControl
      options={[
        { value: 'preset', label: 'Preset' },
        { value: 'custom', label: 'Custom time' },
        { value: 'once', label: 'One-off' },
      ]}
      value="custom"
      onChange={onChange}
      testIdPrefix="mode"
      label="Schedule mode"
    />,
  );

  expect(screen.getByRole('tablist', { name: 'Schedule mode' })).toHaveTextContent('PresetCustom timeOne-off');
  expect(screen.getAllByRole('tab').map((tab) => tab.dataset.state)).toEqual(['inactive', 'active', 'inactive']);

  await userEvent.click(screen.getByTestId('mode-once'));
  expect(onChange).toHaveBeenCalledExactlyOnceWith('once');
});
