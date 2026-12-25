import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogTitle } from '../alert-dialog';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '../dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../dropdown-menu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../tabs';

afterEach(cleanup);

interface PartProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  name?: string;
  children?: ReactNode;
}

function Plain({ open, onOpenChange, name = 'Rename', children }: PartProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>{name}</DialogTitle>
        <DialogDescription>Text</DialogDescription>
        <input aria-label={`${name} field`} />
        {children}
      </DialogContent>
    </Dialog>
  );
}

function Alerting({ open, onOpenChange }: PartProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent aria-describedby={undefined}>
        <AlertDialogTitle>Remove</AlertDialogTitle>
        <AlertDialogCancel>Cancel</AlertDialogCancel>
      </AlertDialogContent>
    </AlertDialog>
  );
}

type Part = typeof Plain | typeof Alerting;

function FromButton({ part: Part }: { part: Part }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      <Part open={open} onOpenChange={setOpen} />
    </>
  );
}

function FromMenu({ part: Part }: { part: Part }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger>Actions</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onSelect={() => setOpen(true)}>Open</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Part open={open} onOpenChange={setOpen} />
    </>
  );
}

async function closeTo(name: string, role = 'button') {
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(screen.getByRole(role, { name })).toHaveFocus());
}

it.each([
  ['a dialog', Plain],
  ['an alert', Alerting],
])('returns from %s to the button, or to the button of the menu, that opened it', async (_name, part) => {
  const view = render(<FromButton part={part} />);
  // Twice, for a dialog that stays mounted while it is closed.
  for (let time = 0; time < 2; time++) {
    screen.getByRole('button', { name: 'Open' }).focus();
    await userEvent.keyboard('{Enter}');
    await closeTo('Open');
  }
  view.unmount();

  render(<FromMenu part={part} />);
  screen.getByRole('button', { name: 'Actions' }).focus();
  await userEvent.keyboard('{Enter}');
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Open' }));
  await closeTo('Actions');
});

it('returns from a nested dialog to its opener, and to the outer dialog when that is gone', async () => {
  function Nested() {
    const [outer, setOuter] = useState(true);
    const [inner, setInner] = useState(false);
    const [row, setRow] = useState(true);
    return (
      <Plain open={outer} onOpenChange={setOuter} name="Outer">
        {row && <button onClick={() => setInner(true)}>Row</button>}
        <Plain open={inner} onOpenChange={setInner} name="Inner">
          <button onClick={() => setRow(false)}>Delete row</button>
        </Plain>
      </Plain>
    );
  }
  render(<Nested />);
  await userEvent.click(screen.getByRole('button', { name: 'Row' }));
  await closeTo('Row');

  await userEvent.click(screen.getByRole('button', { name: 'Row' }));
  await userEvent.click(screen.getByRole('button', { name: 'Delete row' }));
  await closeTo('Outer', 'dialog');
});

it('leaves a dialog with a trigger to its trigger, wherever the focus was', async () => {
  render(
    <>
      <input aria-label="Elsewhere" />
      <Dialog>
        <DialogTrigger>Details</DialogTrigger>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Details</DialogTitle>
        </DialogContent>
      </Dialog>
    </>,
  );
  screen.getByLabelText('Elsewhere').focus();
  // WebKit doesn't focus a clicked button, so the focus is still elsewhere when the dialog opens.
  screen.getByRole('button', { name: 'Details' }).click();
  await screen.findByRole('dialog');
  await closeTo('Details');
});

it('goes to the tab of the page when what opened the dialog was removed', async () => {
  function Page() {
    const [row, setRow] = useState(true);
    const [open, setOpen] = useState(false);
    return (
      <Tabs defaultValue="bots">
        <TabsList>
          <TabsTrigger value="bots">Bots</TabsTrigger>
        </TabsList>
        <TabsContent value="bots">
          {row && <button onClick={() => setOpen(true)}>Remove</button>}
          <Plain open={open} onOpenChange={setOpen}>
            <button onClick={() => setRow(false)}>Confirm</button>
          </Plain>
        </TabsContent>
      </Tabs>
    );
  }
  render(<Page />);
  await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
  await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
  await closeTo('Bots', 'tab');
});

it('leaves the focus where the dialog’s action put it', async () => {
  function Chat() {
    const [open, setOpen] = useState(false);
    const message = useRef<HTMLInputElement>(null);
    useEffect(() => {
      if (!open) message.current?.focus();
    }, [open]);
    return (
      <>
        <button onClick={() => setOpen(true)}>Open</button>
        <input aria-label="Message" ref={message} />
        <Plain open={open} onOpenChange={setOpen} />
      </>
    );
  }
  render(<Chat />);
  await userEvent.click(screen.getByRole('button', { name: 'Open' }));
  await closeTo('Message', 'textbox');
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.getByLabelText('Message')).toHaveFocus();
});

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

/** A browser moves the focus to the page when its control is disabled. jsdom leaves it there. */
const disable = (control: HTMLButtonElement | HTMLInputElement) => {
  control.blur();
  control.disabled = true;
};

it.each([
  ['a dialog', 'Rename'],
  ['a question', 'Remove'],
])('keeps the focus in %s while its button is busy, and gives it back', async (_kind, name) => {
  const save = <button>Save</button>;
  render(
    name === 'Rename' ? (
      <Plain open>{save}</Plain>
    ) : (
      <AlertDialog open>
        <AlertDialogContent aria-describedby={undefined}>
          <AlertDialogTitle>Remove</AlertDialogTitle>
          {save}
        </AlertDialogContent>
      </AlertDialog>
    ),
  );
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Save' });
  button.focus();
  disable(button);
  const dialog = screen.getByRole(name === 'Rename' ? 'dialog' : 'alertdialog');
  await waitFor(() => expect(dialog).toHaveFocus());
  button.disabled = false;
  await waitFor(() => expect(button).toHaveFocus());
});

it('gives it back to the field a dialog opened on, too', async () => {
  render(<Plain open />);
  const field = screen.getByRole<HTMLInputElement>('textbox');
  await waitFor(() => expect(field).toHaveFocus());
  disable(field);
  await waitFor(() => expect(screen.getByRole('dialog')).toHaveFocus());
  field.disabled = false;
  await waitFor(() => expect(field).toHaveFocus());
});

it('leaves the focus on the field in use, whichever button turns off or on again', async () => {
  render(
    <Plain open>
      <button>Save</button>
    </Plain>,
  );
  const field = screen.getByRole('textbox');
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Save' });
  button.focus();
  disable(button);
  await waitFor(() => expect(screen.getByRole('dialog')).toHaveFocus());
  field.focus();
  button.disabled = false;
  await Promise.resolve();
  expect(field).toHaveFocus();
  button.disabled = true;
  await Promise.resolve();
  expect(field).toHaveFocus();
});
