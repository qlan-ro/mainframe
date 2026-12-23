import { useState } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../dialog';
import { useHeldPageFocus } from '../page-focus';

afterEach(cleanup);

const settled = () => new Promise((resolve) => setTimeout(resolve, 80));

/** A browser moves the focus to the page when its control is disabled. jsdom leaves it there. */
const setDisabled = (control: HTMLButtonElement, disabled: boolean) => {
  if (disabled) control.blur();
  control.disabled = disabled;
};

function Workers() {
  useHeldPageFocus();
  const [workers, setWorkers] = useState(['Studio', 'Atlas']);
  const [asked, setAsked] = useState<string>();
  const remove = (worker: string) => setWorkers((all) => all.filter((name) => name !== worker));
  return (
    <main>
      <ul aria-label="Workers">
        {workers.map((worker) => (
          <li key={worker}>
            <button onClick={() => remove(worker)}>Remove {worker}</button>
            <button onClick={() => setAsked(worker)}>Ask {worker}</button>
          </li>
        ))}
      </ul>
      <button>Add</button>
      <form aria-label="Message" data-focus-home="input">
        <input aria-label="Text" />
        <span>
          <button type="button">Send</button>
        </span>
      </form>
      <Dialog open={asked !== undefined} onOpenChange={() => setAsked(undefined)}>
        <DialogContent>
          <DialogTitle>Remove</DialogTitle>
          <DialogDescription>Text</DialogDescription>
          <button
            onClick={() => {
              if (asked) remove(asked);
              setAsked(undefined);
            }}
          >
            Confirm
          </button>
        </DialogContent>
      </Dialog>
    </main>
  );
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });

it.each([
  ['its own button', async () => userEvent.click(button('Remove Studio'))],
  [
    'a dialog',
    async () => {
      await userEvent.click(button('Ask Studio'));
      await userEvent.click(button('Confirm'));
    },
  ],
])('stays by the row that %s removed, and Tab goes on from there', async (_what, act) => {
  render(<Workers />);
  await act();
  const list = screen.getByRole('list', { name: 'Workers' });
  await waitFor(() => expect(list).toHaveFocus());
  await userEvent.tab();
  expect(button('Remove Atlas')).toHaveFocus();
  expect(list).not.toHaveAttribute('tabindex');
});

it('keeps the focus near a button that is off during its work, and gives it back', async () => {
  render(<Workers />);
  const add = button('Add');
  add.focus();
  setDisabled(add, true);
  await waitFor(() => expect(screen.getByRole('main')).toHaveFocus());
  setDisabled(add, false);
  await waitFor(() => expect(add).toHaveFocus());
});

it('goes to the text field of the form whose Send turned off, also when the click left no focus', async () => {
  render(<Workers />);
  const send = button('Send');
  // WebKit doesn't focus a clicked button.
  await userEvent.pointer({ keys: '[MouseLeft]', target: send });
  send.blur();
  setDisabled(send, true);
  await waitFor(() => expect(screen.getByLabelText('Text')).toHaveFocus());
});

it('leaves the text field alone when Send turns on again, for the person types there', async () => {
  render(<Workers />);
  const send = button('Send');
  await userEvent.click(send);
  setDisabled(send, true);
  const text = screen.getByLabelText('Text');
  await waitFor(() => expect(text).toHaveFocus());
  await userEvent.keyboard('next');
  setDisabled(send, false);
  await settled();
  await userEvent.keyboard(' one');
  expect(text).toHaveFocus();
  expect(text).toHaveValue('next one');
});

it('lets go once the person clicks the page', async () => {
  render(<Workers />);
  await userEvent.click(button('Remove Studio'));
  const list = screen.getByRole('list', { name: 'Workers' });
  await waitFor(() => expect(list).toHaveFocus());
  list.blur();
  await settled();
  list.append(document.createElement('li'));
  await settled();
  expect(document.body).toHaveFocus();
});

it('leaves the focus where the person or the action put it', async () => {
  render(<Workers />);
  const add = button('Add');
  add.focus();
  setDisabled(add, true);
  screen.getByLabelText('Text').focus();
  await settled();
  setDisabled(add, false);
  await settled();
  expect(screen.getByLabelText('Text')).toHaveFocus();

  add.focus();
  add.blur();
  await settled();
  setDisabled(add, true);
  await settled();
  expect(document.body).toHaveFocus();
});
