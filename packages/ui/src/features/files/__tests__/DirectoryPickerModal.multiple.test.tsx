import { browse, folder, get, click, press, typePath } from './picker-fixture';
import { expect, it, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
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
  expect(get('up')).toBeVisible();
  expect(get('filter')).toHaveFocus();
  await act(async () => fireEvent.keyDown(get('filter'), { key: 'ArrowLeft' }));
  expect(get('path-input')).toHaveValue('/');
  await act(async () => fireEvent.keyDown(get('path-input'), { key: 'Escape' }));
  view.unmount();
  browse.mockResolvedValue([folder('/a'), folder('/b')]);
  render(<DirectoryPickerModal />);
  await pick();
  expect(get('row-/a')).toHaveAttribute('aria-pressed', 'true');
  await click(get('cancel'));
  await pick();
  expect(get('row-/a')).toHaveAttribute('aria-pressed', 'false');
  await click(get('row-/a'));
  await click(get('confirm'));
  await pick();
  expect(get('confirm')).toHaveAttribute('aria-disabled', 'true');
});
