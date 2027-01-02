import { fireEvent, render, screen } from '@testing-library/react';
import { Slot } from 'radix-ui';
import { expect, it, vi } from 'vitest';
import { RemoveTileButton } from '../DraftTile';

it('removes one picture on a double click: neither its own handler nor the one around it runs again', () => {
  const own = vi.fn();
  const around = vi.fn();
  render(
    <Slot.Root onClick={around}>
      <RemoveTileButton label="Remove fern.png" onClick={own} />
    </Slot.Root>,
  );
  const remove = screen.getByRole('button', { name: 'Remove fern.png' });
  fireEvent.click(remove, { detail: 1 });
  fireEvent.click(remove, { detail: 2 });
  expect(own).toHaveBeenCalledOnce();
  expect(around).toHaveBeenCalledOnce();
});
