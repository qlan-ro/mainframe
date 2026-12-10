import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { TokenDescriptor } from '../../domain/tokens';
import { TokenChip } from '../TokenChip';

const PR: TokenDescriptor = {
  ref: { stepId: 'open-pr', output: 'prUrl' },
  label: 'PR',
  type: 'object',
  sourceKind: 'action',
  source: 'Create a pull request',
  fields: ['url', 'title'],
};

it.each<[string, TokenDescriptor | null, string | undefined, string]>([
  ['a resolved token', PR, undefined, 'PR'],
  ['a field drilled into a token', PR, 'url', 'PR › url'],
  ['a token whose producer is gone', null, undefined, 'Missing value'],
])('shows %s, removable only when it is told how', (_name, descriptor, field, text) => {
  const onRemove = vi.fn();
  const { rerender } = render(<TokenChip descriptor={descriptor} field={field} testId="chip" />);
  expect(screen.getByTestId('chip').textContent).toBe(text);
  expect(screen.queryByTestId('chip-remove')).not.toBeInTheDocument();

  rerender(<TokenChip descriptor={descriptor} field={field} onRemove={onRemove} testId="chip" />);
  fireEvent.click(screen.getByTestId('chip-remove'));
  expect(onRemove).toHaveBeenCalledOnce();
});
