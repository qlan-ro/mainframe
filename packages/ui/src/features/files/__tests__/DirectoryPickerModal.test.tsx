import { browse, PROJ, folder, get, query, click, press, typePath, rows, field } from './picker-fixture';
import { expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { act, render, screen } from '@testing-library/react';
import { useRecentDirectories } from '@/store/recent-directories';
import { DirectoryPickerModal } from '../DirectoryPickerModal';
import { useDirectoryPicker } from '../use-directory-picker';

function request(mode?: 'file') {
  let picked!: Promise<string | null>;
  act(() => {
    picked = useDirectoryPicker.getState().pickDirectory({ mode });
  });
  return picked;
}

async function open(root: object[] = [folder(PROJ)], mode?: 'file') {
  browse.mockResolvedValueOnce(root);
  render(<DirectoryPickerModal />);
  const picked = request(mode);
  await act(async () => {});
  return { picked };
}

it('picks a directory listed under home once its row is selected, then closes', async () => {
  const { picked } = await open();
  expect(screen.getByRole('dialog')).toHaveAccessibleName('Add a folder from this Mac');
  expect(browse).toHaveBeenCalledExactlyOnceWith(31415, '~', { includeFiles: false });
  expect(query('start')).toBeNull();
  expect(get('confirm')).toHaveAttribute('aria-disabled', 'true');
  expect(get('confirm').textContent).toBe('Add folder');

  await click(get(`row-${PROJ}`));
  expect(get(`row-${PROJ}`)).toHaveAttribute('aria-selected', 'true');
  expect(get('crumbs')).toHaveTextContent('me');
  await click(get('confirm'));
  await expect(picked).resolves.toBe(PROJ);
  expect(useDirectoryPicker.getState().pending).toBeNull();
  expect(query('confirm')).toBeNull();
});

it('accepts only a file in file mode, and leaves recent directories out of it', async () => {
  useRecentDirectories.setState({ paths: ['/Users/me/alpha'] });
  const readme = { name: 'readme.md', path: '/Users/me/readme.md', type: 'file' };
  const { picked } = await open([folder(PROJ), readme], 'file');
  expect(screen.getByRole('dialog')).toHaveAccessibleName('Select file');
  expect(browse).toHaveBeenCalledWith(31415, '~', { includeFiles: true });
  expect(query('start')).toBeNull();

  await click(get(`row-${PROJ}`));
  expect(get('confirm')).toHaveAttribute('aria-disabled', 'true');
  await click(get(`row-${readme.path}`));
  await click(get('confirm'));
  await expect(picked).resolves.toBe(readme.path);
});

it('clears the previous file and listing as soon as navigation starts, even if it fails', async () => {
  const file = { name: 'notes.txt', path: '/notes.txt', type: 'file' };
  await open([file], 'file');
  await click(get(`row-${file.path}`));
  expect(get('confirm')).not.toHaveAttribute('aria-disabled');

  let reject!: (error: Error) => void;
  browse.mockReturnValueOnce(new Promise((_, fail) => (reject = fail)));
  typePath('/denied');
  await press('Enter');
  expect(get('loading')).toBeVisible();
  expect(get('confirm')).toHaveAttribute('aria-disabled', 'true');
  expect(get('selected-path').textContent).toBe('/denied');
  expect(rows()).toEqual([]);

  await act(async () => reject(new Error('EACCES')));
  expect(get('error')).toHaveTextContent('/denied');
  expect(get('confirm')).toHaveAttribute('aria-disabled', 'true');
  expect(rows()).toEqual([]);
});

it.each([['Cancel', () => get('cancel')]])('%s resolves null and closes', async (_name, button) => {
  const { picked } = await open();
  await click(button());
  await expect(picked).resolves.toBeNull();
  expect(useDirectoryPicker.getState().pending).toBeNull();
});

it.each([
  ['a pasted path', ' /srv/code ', '/srv/code', '/srvcode'],
  ['a path under home, made absolute', '~/code', '/Users/me/code', 'mecode'],
])('selects the folder opened from %s, even one that lists no folders', async (_name, typed, picks, shown) => {
  const { picked } = await open();
  typePath(typed);
  await press('Enter');
  expect(get('empty')).toHaveTextContent('No folders here');
  expect(get('crumbs').textContent).toBe(shown);
  await click(get('confirm'));
  await expect(picked).resolves.toBe(picks);
});

it('never offers the open folder as a file, and says when it is empty', async () => {
  await open([], 'file');
  expect(get('empty')).toHaveTextContent('This folder is empty');
  expect(query('loading')).toBeNull();
  expect(get('confirm')).toHaveAttribute('aria-disabled', 'true');
});

it.each([
  ['its children, skipping itself', `row-${PROJ}/sub`, [folder(PROJ), folder(`${PROJ}/sub`)]],
  ['that it holds no folders', `node-empty-${PROJ}`, []],
  ['that it failed to load', `load-error-${PROJ}`, new Error('EACCES')],
])('an expanded folder shows a loading row, then %s', async (_name, shown, children) => {
  let settle!: () => void;
  await open([folder(PROJ)], 'file');
  browse.mockReturnValueOnce(
    new Promise((resolve, reject) => {
      settle = () => (children instanceof Error ? reject(children) : resolve(children));
    }),
  );
  await click(get(`row-${PROJ}`));
  expect(get(`node-loading-${PROJ}`)).toBeInTheDocument();
  expect(query(shown)).toBeNull();
  await act(async () => settle());
  expect(get(shown)).toBeInTheDocument();
  expect(query(`node-loading-${PROJ}`)).toBeNull();
});

it('browses any root typed into the field and reports one it cannot open', async () => {
  useRecentDirectories.setState({ paths: ['/Users/me/alpha'] });
  await open();
  browse.mockRejectedValueOnce(new Error('ENOENT'));
  typePath('/nope/bad');
  await press('Enter');
  expect(get('error')).toHaveTextContent('/nope/bad');
  expect(rows()).toEqual([]);

  browse.mockResolvedValueOnce([folder('/Users/me/other/thing')]);
  typePath(' /Users/me/other ');
  await press('Enter');
  expect(browse).toHaveBeenLastCalledWith(31415, '/Users/me/other', { includeFiles: false });
  expect(rows()).toEqual(['thing']);
  expect(get('crumbs').textContent).toBe('meother');
  expect(field()).toHaveValue('');
  expect(query('error')).toBeNull();
  expect(query('start')).toBeNull();
});

it('Escape clears the field first, and closes the picker only from an empty one', async () => {
  const { picked } = await open();
  const elsewhere = vi.fn();
  document.addEventListener('keydown', elsewhere, { capture: true });
  typePath('/Users/me/typo');
  await press('Escape');
  document.removeEventListener('keydown', elsewhere, { capture: true });
  expect(field()).toHaveValue('');
  expect(elsewhere).not.toHaveBeenCalled();
  await press('Escape');
  await expect(picked).resolves.toBeNull();
  expect(query('search')).toBeNull();
});

it('picks a recent directory only once it is confirmed, and moves it to the front', async () => {
  useRecentDirectories.setState({ paths: ['/Users/me/alpha', '/Users/me/beta'] });
  const { picked } = await open();
  await click(get('row-/Users/me/beta'));
  expect(useDirectoryPicker.getState().pending).not.toBeNull();
  await click(get('confirm'));
  await expect(picked).resolves.toBe('/Users/me/beta');
  expect(useRecentDirectories.getState().paths).toEqual(['/Users/me/beta', '/Users/me/alpha']);
});

it('walks and picks from the field with the keyboard alone', async () => {
  const { picked } = await open([folder('/Users/me/docs'), folder(PROJ)]);
  await press('ArrowDown');
  browse.mockResolvedValueOnce([folder(`${PROJ}/api`), folder(`${PROJ}/web`)]);
  await press('ArrowRight');
  expect(get('crumbs').textContent).toBe('meproj');
  typePath('we');
  await press('Enter');
  expect(rows()).toEqual(['web']);
  typePath('');
  browse.mockResolvedValueOnce([folder(PROJ)]);
  await press('ArrowLeft');
  expect(get('crumbs').textContent).toBe('me');
  await press('Enter');
  await click(get('confirm'));
  await expect(picked).resolves.toBe(PROJ);
});

it('retries an expanded folder without letting an earlier failure hide the new list', async () => {
  await open([folder(PROJ)], 'file');
  vi.useFakeTimers();
  try {
    let fail!: (error: Error) => void;
    browse.mockReturnValueOnce(
      new Promise((_, reject) => {
        fail = reject;
      }),
    );
    await click(get(`row-${PROJ}`));
    await act(() => vi.advanceTimersByTimeAsync(10000));
    let finish!: (items: object[]) => void;
    browse.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await click(screen.getByRole('button', { name: 'Retry' }));
    expect(screen.getByText('Retrying…')).toBeVisible();
    await act(async () => finish([folder(PROJ + '/docs')]));
    await act(async () => fail(new Error('Offline')));
    expect(get(`row-${PROJ}/docs`)).toBeVisible();
  } finally {
    vi.useRealTimers();
  }
});

it('retries a slow folder and ignores its late answer', async () => {
  vi.useFakeTimers();
  try {
    let finish!: (entries: object[]) => void;
    browse.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await open();
    await act(() => vi.advanceTimersByTimeAsync(11000));
    await click(screen.getByRole('button', { name: 'Retry' }));
    await act(async () => finish([folder('/late')]));
    expect(rows()).toEqual(['proj']);
  } finally {
    vi.useRealTimers();
  }
});

it('a second request resolves the first with null and ignores its late listing', async () => {
  let listFirst!: (entries: object[]) => void;
  browse.mockReturnValueOnce(new Promise((resolve) => (listFirst = resolve)));
  render(<DirectoryPickerModal />);
  const first = request();
  browse.mockResolvedValueOnce([folder('/Users/me/second')]);
  const second = request();
  await expect(first).resolves.toBeNull();
  await act(async () => listFirst([folder('/Users/me/stale')]));
  expect(rows()).toEqual(['second']);
  await click(get('row-/Users/me/second'));
  await click(get('confirm'));
  await expect(second).resolves.toBe('/Users/me/second');
});

it('accepts a pasted absolute folder after a successful browse even when empty', async () => {
  const { picked } = await open();
  typePath('/srv/artwork');
  await press('Enter');
  expect(get('empty')).toBeVisible();
  expect(get('confirm')).not.toHaveAttribute('aria-disabled');
  await click(get('confirm'));
  await expect(picked).resolves.toBe('/srv/artwork');
});

it('never picks the open folder instead of a path typed without Enter', async () => {
  const user = userEvent.setup();
  const { picked } = await open([]);
  await user.click(field());
  typePath('/srv/artwork');
  let listed!: (entries: object[]) => void;
  browse.mockReturnValueOnce(new Promise((resolve) => (listed = resolve)));
  await user.click(get('confirm'));
  await act(async () => listed([]));
  await user.click(get('confirm'));
  await expect(picked).resolves.toBe('/srv/artwork');
});

it('keeps recent folders on the worker where they were picked', async () => {
  const { getActiveDaemon, setActiveDaemon } = await import('@/lib/daemon/active-daemon');
  const previous = getActiveDaemon();
  try {
    useRecentDirectories.getState().addRecent('/Users/me/local-only');
    setActiveDaemon({
      id: 'remote-1',
      label: 'Server',
      kind: 'remote',
      baseUrl: 'https://worker.example',
      token: 'test',
    });
    const { picked } = await open([folder('/srv/on-worker')]);
    expect(query('start')).toBeNull();
    await click(get('row-/srv/on-worker'));
    await click(get('confirm'));
    await expect(picked).resolves.toBe('/srv/on-worker');
    expect(useRecentDirectories.getState().paths).toEqual(['/Users/me/local-only']);
  } finally {
    act(() => setActiveDaemon(previous));
  }
});
