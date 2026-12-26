import { browse, folder, get, click, press, typePath } from './picker-fixture';
import { expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { DirectoryPickerModal } from '../DirectoryPickerModal';
import { useDirectoryPicker } from '../use-directory-picker';
it('adds several folders together and excludes ones already linked', async () => {
  const onMultiple = vi.fn();
  browse.mockResolvedValueOnce([folder('/a'), folder('/b'), folder('/c')]);
  render(<DirectoryPickerModal />);
  await act(async () => {
    void useDirectoryPicker.getState().pickDirectory({ existing: ['/a'], onMultiple });
  });
  expect(get('row-/a')).toHaveAttribute('aria-disabled', 'true');
  await click(get('row-/b'));
  await click(get('row-/c'));
  expect(get('picked')).toHaveTextContent('b, c');
  expect(get('confirm')).toHaveTextContent('Add 2 folders');
  await click(get('confirm'));
  expect(onMultiple).toHaveBeenCalledWith(['/b', '/c']);
});

it('keeps ticks through empty folders, keyboard navigation and a restart until confirmed or cancelled', async () => {
  browse.mockResolvedValueOnce([folder('/a'), folder('/b')]);
  const view = render(<DirectoryPickerModal />);
  const pick = () =>
    act(async () => {
      void useDirectoryPicker.getState().pickDirectory({ onMultiple: vi.fn(), scope: 'create' });
    });
  await pick();
  await click(get('row-/a'));
  typePath('/empty');
  await press('Enter');
  expect(get('picked')).toHaveTextContent('a');
  expect(get('search')).toHaveFocus();
  await press('ArrowLeft');
  expect(get('crumbs').textContent).toBe('/');
  await press('Escape');
  view.unmount();
  browse.mockResolvedValue([folder('/a'), folder('/b')]);
  render(<DirectoryPickerModal />);
  await pick();
  expect(get('row-/a')).toHaveAttribute('aria-selected', 'true');
  await click(get('cancel'));
  await pick();
  expect(get('row-/a')).toHaveAttribute('aria-selected', 'false');
  await click(get('row-/a'));
  await click(get('confirm'));
  await pick();
  expect(get('confirm')).toHaveAttribute('aria-disabled', 'true');
});
