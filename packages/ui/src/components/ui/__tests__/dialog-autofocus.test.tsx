/** A dialog that opens on a field with React's `autoFocus` keeps the focus as any other dialog does. */
import { useState, type ReactNode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { AlertDialog, AlertDialogContent, AlertDialogTitle } from '../alert-dialog';
import { Dialog, DialogContent, DialogTitle } from '../dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../dropdown-menu';

async function closeTo(name: string) {
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(screen.getByRole('button', { name })).toHaveFocus());
}

function Behind({ children }: { children: ReactNode }) {
  return (
    <>
      <input aria-label="Message" />
      {children}
    </>
  );
}
const autoFocused = <input autoFocus aria-label="Name" />;

it.each([
  [
    'a dialog',
    <Dialog open>
      <DialogContent aria-describedby={undefined}>
        <DialogTitle>Create</DialogTitle>
        {autoFocused}
      </DialogContent>
    </Dialog>,
  ],
  [
    'an alert',
    <AlertDialog open>
      <AlertDialogContent aria-describedby={undefined}>
        <AlertDialogTitle>Create</AlertDialogTitle>
        {autoFocused}
      </AlertDialogContent>
    </AlertDialog>,
  ],
])('brings the focus back to the autofocused field of %s when it leaves for the page behind', (_kind, dialog) => {
  render(<Behind>{dialog}</Behind>);
  expect(screen.getByLabelText('Name')).toHaveFocus();
  screen.getByLabelText('Message').focus();
  expect(screen.getByLabelText('Name')).toHaveFocus();
});

it('lets the focus go on to a nested dialog and to a menu opened from an autofocused field’s dialog', async () => {
  function Outer() {
    const [inner, setInner] = useState(false);
    return (
      <Dialog open>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Outer</DialogTitle>
          {autoFocused}
          <button onClick={() => setInner(true)}>More</button>
          <DropdownMenu>
            <DropdownMenuTrigger>Actions</DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem>Copy</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Dialog open={inner} onOpenChange={setInner}>
            <DialogContent aria-describedby={undefined}>
              <DialogTitle>Inner</DialogTitle>
              <input autoFocus aria-label="Inner name" />
            </DialogContent>
          </Dialog>
        </DialogContent>
      </Dialog>
    );
  }
  render(<Outer />);
  screen.getByRole('button', { name: 'Actions' }).focus();
  await userEvent.keyboard('{Enter}');
  await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Copy' })).toHaveFocus());
  await closeTo('Actions');

  await userEvent.click(screen.getByRole('button', { name: 'More' }));
  await waitFor(() => expect(screen.getByLabelText('Inner name')).toHaveFocus());
  screen.getByLabelText('Name').focus();
  expect(screen.getByLabelText('Inner name')).toHaveFocus();
  await closeTo('More');
});
