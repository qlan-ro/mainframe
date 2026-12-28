import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Input } from '../input';
import { Textarea } from '../textarea';

it.each([Input, Textarea])('replaces field guidance with the reason for rejection', (Field) => {
  const { rerender } = render(<Field help="Use a dash" />);
  expect(screen.getByRole('textbox')).toHaveAccessibleDescription('Use a dash');
  rerender(<Field help="Use a dash" error="Remove spaces" />);
  expect(screen.queryByText('Use a dash')).toBeNull();
  expect(screen.getByRole('textbox')).toHaveAccessibleDescription('Remove spaces');
  expect(screen.getByRole('textbox')).toBeInvalid();
});
