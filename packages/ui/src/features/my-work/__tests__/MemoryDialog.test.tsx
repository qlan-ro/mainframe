import { useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useConfirmBridge } from '@/lib/confirm-bridge';
import { MemoryDialog } from '../MemoryDialog';
import { readGlobalMemory, writeGlobalMemory } from '../my-work-storage';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

function Opener({ accountId }: { accountId: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Memory</button>
      {open && <MemoryDialog accountId={accountId} close={() => setOpen(false)} />}
    </>
  );
}
const memory = (accountId: string | null) => (
  <TooltipProvider>
    <Opener key={accountId} accountId={accountId} />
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

it('opens a longer memory from before whole, and saves it once it is short enough', async () => {
  const before = '記'.repeat(3000);
  writeGlobalMemory(null, before);
  render(memory(null));
  await press('Memory');
  expect(field()).toHaveValue(before);
  expect(screen.getByTestId('my-work-memory-budget')).toHaveTextContent('Remove about 1,667 characters.');
  expect(screen.getByTestId('my-work-memory-save')).toHaveAttribute('aria-disabled', 'true');

  fireEvent.change(field(), { target: { value: '記'.repeat(1200) } });
  expect(screen.getByTestId('my-work-memory-budget')).toHaveTextContent('90% of the space is used.');
  await user.click(screen.getByTestId('my-work-memory-save'));
  expect(readGlobalMemory(null)).toBe('記'.repeat(1200));
});
