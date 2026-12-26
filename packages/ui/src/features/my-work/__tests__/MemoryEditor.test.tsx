import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useConfirmBridge } from '@/lib/confirm-bridge';
import { MemoryEditor } from '../MemoryEditor';
import { readGlobalMemory } from '../my-work-storage';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

const memory = (accountId: string | null) => (
  <TooltipProvider>
    <MemoryEditor key={accountId} accountId={accountId} />
  </TooltipProvider>
);
const user = userEvent.setup();
const press = (name: string) => user.click(screen.getByRole('button', { name }));
const field = () => screen.getByRole('textbox', { name: 'Across my projects' });

it('keeps preferences per account and supports cancel and clearing', async () => {
  const view = render(memory('memory-fixture'));
  await press('Memory');
  await user.type(field(), 'Use short replies');
  await press('Save');
  expect(readGlobalMemory('memory-fixture')).toBe('Use short replies');
  view.rerender(memory(null));
  await press('Memory');
  expect(field()).toHaveValue('');
  await press('Cancel');

  view.rerender(memory('memory-fixture'));
  await press('Memory');
  await user.clear(field());
  await press('Cancel');
  expect(screen.getByRole('dialog')).toBeVisible();
  await act(async () => useConfirmBridge.getState().resolve(true));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(readGlobalMemory('memory-fixture')).toBe('Use short replies');
  await press('Memory');
  await user.clear(field());
  await press('Save');
  expect(readGlobalMemory('memory-fixture')).toBe('');
});

it('keeps text it could not save in the open dialog until it is saved', async () => {
  render(memory('retry-fixture'));
  const failure = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw new DOMException('Storage full', 'QuotaExceededError');
  });
  await press('Memory');
  await user.type(field(), 'Keep this preference');
  await press('Save');
  expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent('Couldn’t save memory');
  expect(field()).toHaveValue('Keep this preference');
  failure.mockRestore();
  await press('Try again');
  expect(readGlobalMemory('retry-fixture')).toBe('Keep this preference');
});
