import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { BranchSelect } from '../BranchSelect';

it('asks for a branch until one is picked, marking the current one', () => {
  const onChange = vi.fn();
  const select = (value: string) => (
    <BranchSelect value={value} options={['main', 'dev']} currentBranch="main" onChange={onChange} testId="bs" />
  );
  const { rerender } = render(select(''));
  expect(screen.getByTestId('bs')).toHaveTextContent('Select…');
  fireEvent.click(screen.getByTestId('bs'));
  expect(screen.getByTestId('bs-option-main')).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('bs-option-dev'));
  expect(onChange).toHaveBeenCalledExactlyOnceWith('dev');
  rerender(select('main'));
  expect(screen.getByTestId('bs')).toHaveTextContent('main (current)');
});
