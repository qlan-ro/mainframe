import { SortMenu } from '../sort-menu';
import { expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Select, SelectValue, SelectContent, SelectItem, SelectTrigger } from '../select';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '../dropdown-menu';

it('opens long lists ready to search and accepts the first matching name with Enter', async () => {
  const names = ['main', 'fix/login', 'docs/login', ...Array.from({ length: 7 }, (_, i) => 'topic/' + i)];
  render(
    <Select defaultValue="main">
      <SelectTrigger>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {names.map((name) => (
          <SelectItem key={name} value={name}>
            {name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>,
  );
  await userEvent.click(screen.getByRole('combobox'));
  const search = await screen.findByRole('searchbox');
  await waitFor(() => expect(search).toHaveFocus());
  await userEvent.keyboard('LOGIN');
  expect(screen.getAllByRole('option')).toHaveLength(2);
  await userEvent.keyboard('{ArrowDown}');
  expect(screen.getByRole('option', { name: 'fix/login' })).toHaveFocus();
  await userEvent.keyboard('{ArrowUp}');
  expect(search).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  expect(screen.getByRole('combobox')).toHaveTextContent('fix/login');
});

it('lets arrow keys reach a disabled action and read why without activating it', async () => {
  const select = vi.fn();
  render(
    <DropdownMenu>
      <DropdownMenuTrigger>Actions</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem>Open</DropdownMenuItem>
        <DropdownMenuItem disabledReason="The file is on Studio." onSelect={select}>
          Reveal
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>,
  );
  await userEvent.tab();
  await userEvent.keyboard('{ArrowDown}');
  const row = await screen.findByRole('menuitem', { name: 'Reveal' });
  await userEvent.keyboard('{ArrowDown}');
  await waitFor(() => expect(row).toHaveFocus());
  expect(row).toHaveAccessibleDescription('The file is on Studio.');
  await userEvent.keyboard('{Enter}');
  await userEvent.click(row);
  expect(row).toBeVisible();
  expect(select).not.toHaveBeenCalled();
});

it('keeps eight options directly available and explains choices only in the open list', async () => {
  render(
    <Select defaultValue="0">
      <SelectTrigger>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {Array.from({ length: 8 }, (_, i) => (
          <SelectItem key={i} value={String(i)} description="Only when asked">
            Mode {i}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>,
  );
  const trigger = screen.getByRole('combobox');
  expect(trigger).toHaveTextContent(/^Mode 0$/);
  await userEvent.click(trigger);
  expect(screen.queryByRole('searchbox')).toBeNull();
  expect(screen.getByRole('option', { name: 'Mode 0' })).toHaveAccessibleDescription('Only when asked');
});

it('picks the named order in one press and never reverses it on a second press', async () => {
  const change = vi.fn();
  const options = [
    { key: 'created', dir: 'desc', label: 'Newest first' },
    { key: 'created', dir: 'asc', label: 'Oldest first' },
  ] as const;
  render(<SortMenu sort={options[0]} options={options} testId="sort" onChange={change} />);
  const trigger = screen.getByRole('combobox');
  await userEvent.click(trigger);
  await userEvent.click(screen.getByRole('option', { name: 'Newest first' }));
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(change).not.toHaveBeenCalled();
  await userEvent.click(trigger);
  await userEvent.click(screen.getByRole('option', { name: 'Oldest first' }));
  expect(change).toHaveBeenCalledExactlyOnceWith({ key: 'created', dir: 'asc' });
  expect(screen.queryByRole('listbox')).toBeNull();
});
