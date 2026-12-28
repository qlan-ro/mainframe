import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { MemoryEditor } from '../MemoryEditor';
import { readGlobalMemory, writeGlobalMemory } from '../my-work-storage';

beforeEach(() => localStorage.clear());

it('opens a longer memory from before whole, and saves it once it is short enough', async () => {
  const before = '記'.repeat(3000);
  writeGlobalMemory(null, before);
  render(
    <TooltipProvider>
      <MemoryEditor accountId={null} />
    </TooltipProvider>,
  );
  const user = userEvent.setup();
  await user.click(screen.getByTestId('my-work-memory'));
  const field = screen.getByTestId('my-work-memory-input');
  expect(field).toHaveValue(before);
  expect(screen.getByTestId('my-work-memory-budget')).toHaveTextContent('Remove about 1,667 characters.');
  expect(screen.getByTestId('my-work-memory-save')).toHaveAttribute('aria-disabled', 'true');

  fireEvent.change(field, { target: { value: '記'.repeat(1200) } });
  expect(screen.getByTestId('my-work-memory-budget')).toHaveTextContent('90% of the space is used.');
  await user.click(screen.getByTestId('my-work-memory-save'));
  expect(readGlobalMemory(null)).toBe('記'.repeat(1200));
});
