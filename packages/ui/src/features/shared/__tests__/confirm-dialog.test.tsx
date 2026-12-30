import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';
import { requestConfirm } from '@/lib/confirm-bridge';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { ConfirmDialog } from '../ConfirmDialog';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('routes confirm and cancel to their own handlers only, with no checkbox unless asked for one', async () => {
  const user = userEvent.setup();
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(<ConfirmDialog open title="Delete session?" onConfirm={onConfirm} onCancel={onCancel} />);
  expect(screen.queryByTestId('confirm-dialog-suppress')).toBeNull();

  await user.click(screen.getByTestId('confirm-dialog-confirm'));
  expect(onConfirm).toHaveBeenCalledTimes(1);
  expect(onCancel).not.toHaveBeenCalled();

  await user.click(screen.getByTestId('confirm-dialog-cancel'));
  expect(onConfirm).toHaveBeenCalledTimes(1);
  expect(onCancel).toHaveBeenCalledTimes(1);
});

it('ignores the second click of the double click that opened it', () => {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(<ConfirmDialog open title="Remove this block?" onConfirm={onConfirm} onCancel={onCancel} />);
  for (const button of ['confirm', 'cancel'])
    fireEvent.click(screen.getByTestId(`confirm-dialog-${button}`), { detail: 2 });
  expect(onConfirm).not.toHaveBeenCalled();
  expect(onCancel).not.toHaveBeenCalled();

  fireEvent.click(screen.getByTestId('confirm-dialog-confirm'), { detail: 0 });
  expect(onConfirm).toHaveBeenCalledOnce();
});

it.each([true, false])('labels the suppress checkbox and reports it turning %s', async (next) => {
  const onChange = vi.fn();
  const suppress = { label: "Don't warn again", checked: !next, onChange };
  render(<ConfirmDialog open title="Change model?" onConfirm={vi.fn()} onCancel={vi.fn()} suppress={suppress} />);

  await userEvent.setup().click(screen.getByLabelText("Don't warn again"));
  expect(onChange).toHaveBeenCalledExactlyOnceWith(next);
});

it('waits for the action, keeps the question on failure and resolves only after retry', async () => {
  const user = userEvent.setup();
  let reject!: (error: Error) => void;
  const first = new Promise<void>((_, fail) => {
    reject = fail;
  });
  const action = vi.fn().mockReturnValueOnce(first).mockResolvedValue(undefined);
  render(<ConfirmDialogHost />);
  let result!: Promise<boolean>;
  act(() => {
    result = requestConfirm({
      title: 'Remove project?',
      name: 'ledger',
      action,
      pendingLabel: 'Removing…',
      confirmLabel: 'Remove project',
    });
  });
  expect(screen.getByText('ledger')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Remove project' }));
  await user.keyboard('{Escape}');
  await user.click(screen.getByRole('button', { name: 'Removing…', busy: true }));
  expect(action).toHaveBeenCalledTimes(1);
  reject(new Error('Session is running.'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Session is running.');
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  await expect(result).resolves.toBe(true);
  expect(action).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

/** Asks to remove a project, and presses the button. */
async function startRemoval(action: () => Promise<void>) {
  render(<ConfirmDialogHost />);
  const user = userEvent.setup();
  let answer!: Promise<boolean>;
  act(() => {
    answer = requestConfirm({ title: 'Remove project?', action });
  });
  await user.click(screen.getByRole('button', { name: 'Confirm' }));
  return { user, answer };
}

it.each(['works', 'fails'])('asks the next question only once a running action %s and is answered', async (outcome) => {
  let settle!: () => void;
  const action = () =>
    new Promise<void>((resolve, reject) => {
      settle = outcome === 'works' ? resolve : () => reject(new Error('Session is running.'));
    });
  const { user, answer } = await startRemoval(action);
  let next!: Promise<boolean>;
  act(() => {
    next = requestConfirm({ title: 'Delete branch?' });
  });
  expect(screen.getByRole('alertdialog', { name: 'Remove project?' })).toBeVisible();
  await act(async () => settle());
  if (outcome === 'fails') {
    expect(screen.getByRole('alert')).toHaveTextContent('Session is running.');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
  }
  await expect(answer).resolves.toBe(outcome === 'works');
  expect(screen.getByRole('alertdialog', { name: 'Delete branch?' })).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  await user.keyboard('{Enter}');
  await expect(next).resolves.toBe(false);
});

it('starts nothing from the card that fades out after its worker was left', async () => {
  const active = getActiveDaemon();
  const action = vi.fn(async () => {});
  render(<ConfirmDialogHost />);
  let answer!: Promise<boolean>;
  act(() => void (answer = requestConfirm({ title: 'Remove key?', action })));
  const button = screen.getByRole('button', { name: 'Confirm' });
  act(() => {
    setActiveDaemon({ ...active, id: 'studio' });
    fireEvent.click(button);
  });
  setActiveDaemon(active);
  await expect(answer).resolves.toBe(false);
  expect(action).not.toHaveBeenCalled();
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

/** A row standing at 40, 100. */
function placeRow(row: HTMLElement) {
  row.getBoundingClientRect = () => new DOMRect(40, 100, 200, 30);
  return row;
}

const askAbout = (row: HTMLElement) =>
  void requestConfirm({ title: 'Delete branch?', name: 'release/2.17', anchor: placeRow(row) });

it('keeps its words and its place beside the row while it fades out', async () => {
  const user = userEvent.setup();
  render(
    <>
      <button onClick={(event) => askAbout(event.currentTarget)}>release/2.17</button>
      <ConfirmDialogHost />
    </>,
  );
  const styles = window.getComputedStyle.bind(window);
  // jsdom runs no animations: a name that changes with the state is what makes Radix wait for one.
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
    const animationName = { get: () => (element as HTMLElement).dataset.state ?? 'none' };
    return Object.defineProperty(styles(element, pseudo), 'animationName', animationName);
  });
  await user.click(screen.getByRole('button'));
  const card = screen.getByRole('alertdialog');
  const placed = { left: '248px', top: '100px' };
  expect(card).toHaveStyle(placed);
  await user.keyboard('{Escape}');
  expect(card).toHaveAttribute('data-state', 'closed');
  expect(card).toBeInTheDocument();
  expect(card).toHaveTextContent('Delete branch?release/2.17');
  expect(card).toHaveStyle(placed);
});

it('keeps its place when the row goes before the action is done', async () => {
  const user = userEvent.setup();
  const measured: (() => void)[] = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(measure: () => void) {
        measured.push(measure);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const row = placeRow(document.createElement('div'));
  document.body.append(row);
  render(<ConfirmDialogHost />);
  let finish!: () => void;
  const action = () => new Promise<void>((done) => (finish = done));
  act(() => void requestConfirm({ title: 'Remove project?', anchor: row, action }));
  await user.click(screen.getByRole('button', { name: 'Confirm' }));
  row.remove();
  act(() => measured[measured.length - 1]!());
  expect(screen.getByRole('alertdialog')).toHaveStyle({ left: '248px' });
  await act(async () => finish());
});

const MENUS = {
  popover: () => (
    <Popover>
      <PopoverTrigger>Branches</PopoverTrigger>
      <PopoverContent>
        <button onClick={(event) => askAbout(event.currentTarget)}>release/2.17</button>
      </PopoverContent>
    </Popover>
  ),
  menu: () => (
    <DropdownMenu>
      <DropdownMenuTrigger>Branches</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem
          onSelect={(event) => {
            event.preventDefault();
            askAbout(event.target as HTMLElement);
          }}
        >
          release/2.17
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ),
};

it.each(['popover', 'menu'] as const)(
  'stands beside a row in an open %s, and gives it the keyboard back',
  async (kind) => {
    const user = userEvent.setup();
    render(
      <>
        {MENUS[kind]()}
        <ConfirmDialogHost />
      </>,
    );
    await user.click(screen.getByRole('button', { name: 'Branches' }));
    const row = screen.getByText('release/2.17');
    await user.click(row);
    expect(screen.getByRole('alertdialog')).toHaveStyle({ left: '248px' });
    expect(row).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await waitFor(() => expect(row).toHaveFocus());
    await user.keyboard('{Escape}');
    expect(row).not.toBeInTheDocument();
  },
);
