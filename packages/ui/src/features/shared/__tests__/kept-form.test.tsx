import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Toaster } from '@/components/ui/sonner';
import { mfToast } from '@/lib/toast';
import { KeptForm, KeptFormsOutlet } from '../KeptForm';
import { useUnsavedForm } from '../use-unsaved-form';

function NameForm({ close }: { close: () => void }) {
  const [name, setName] = useState('');
  const { leave, shown } = useUnsavedForm({
    changed: name !== '',
    saving: false,
    notice: 'New bot wasn’t saved',
    onClose: close,
  });
  return shown ? (
    <form>
      <input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} />
      <button type="button" onClick={() => leave()}>
        Cancel
      </button>
      <button type="button" onClick={close}>
        Save
      </button>
    </form>
  ) : null;
}

function Page() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>New bot</button>
      <KeptForm open={open} onOpen={() => setOpen(true)} onClose={() => setOpen(false)}>
        {(close) => <NameForm close={close} />}
      </KeptForm>
    </>
  );
}

const App = ({ page = true }) => (
  <>
    {page && <Page />}
    <KeptFormsOutlet />
    <Toaster />
  </>
);

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const field = () => screen.queryByLabelText('Name');
function typeAndCancel() {
  press('New bot');
  fireEvent.change(field()!, { target: { value: 'Test reader' } });
  press('Cancel');
  expect(field()).toBeNull();
}

beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => {
  mfToast.dismiss(undefined as never);
  vi.useRealTimers();
});

it('says nothing about a form with nothing in it', () => {
  render(<App />);
  press('New bot');
  press('Cancel');
  expect(field()).toBeNull();
  expect(screen.queryByText('New bot wasn’t saved')).toBeNull();
});

it('Reopen brings back what was typed, also once its page is gone, and it still closes after that', async () => {
  const { rerender } = render(<App />);
  typeAndCancel();
  await screen.findByText('New bot wasn’t saved');
  rerender(<App page={false} />);
  press('Reopen');
  expect(field()).toHaveValue('Test reader');
  press('Save');
  expect(field()).toBeNull();
});

it('starts empty when it is opened anew', () => {
  render(<App />);
  typeAndCancel();
  press('New bot');
  expect(field()).toHaveValue('');
});

it('lets go of what was typed with the notice', async () => {
  render(<App />);
  typeAndCancel();
  await screen.findByText('New bot wasn’t saved');
  await act(() => vi.advanceTimersByTimeAsync(11_000));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Reopen' })).toBeNull());
  press('New bot');
  expect(field()).toHaveValue('');
});

function Items() {
  const [item, setItem] = useState<string | null>(null);
  return (
    <>
      <button onClick={() => setItem('A')}>Open A</button>
      <button onClick={() => setItem('B')}>Open B</button>
      <KeptForm id={'item:' + item} open={item !== null} onOpen={() => setItem(item)} onClose={() => setItem(null)}>
        {(close) => <NameForm close={close} />}
      </KeptForm>
      <KeptFormsOutlet />
      <Toaster />
    </>
  );
}

it('keeps what was typed in one item while another is open, and swaps them without a loss', async () => {
  render(<Items />);
  press('Open A');
  fireEvent.change(field()!, { target: { value: 'Text of A' } });
  press('Cancel');
  press('Open B');
  expect(field()).toHaveValue('');
  fireEvent.change(field()!, { target: { value: 'Text of B' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Reopen' }));
  expect(field()).toHaveValue('Text of A');
  press('Save');
  expect(field()).toBeNull();
  await act(() => vi.advanceTimersByTimeAsync(1_000));
  press('Reopen');
  expect(field()).toHaveValue('Text of B');
});
