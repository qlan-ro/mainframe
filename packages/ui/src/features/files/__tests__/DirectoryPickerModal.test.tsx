import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useRecentDirectories } from '@/store/recent-directories';
import { DirectoryPickerModal } from '../DirectoryPickerModal';
import { useDirectoryPicker } from '../use-directory-picker';

const browse = vi.hoisted(() => vi.fn());
/** The daemon answers a typed path with the folder's real absolute one. */
vi.mock('@/lib/api/files', () => ({
  browseFilesystem: browse,
  openFolder: async (port: number, path: string, opts: object) => ({
    entries: await browse(port, path, opts),
    path: path.replace(/^~/, '/Users/me'),
  }),
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));

const PROJ = '/Users/me/proj';
const folder = (path: string) => ({ name: path.split('/').pop()!, path, type: 'directory' });
const get = (id: string) => screen.getByTestId(`directory-picker-${id}`);
const query = (id: string) => screen.queryByTestId(`directory-picker-${id}`);
const click = (target: Element) => act(async () => fireEvent.click(target));
const press = (key: string) => act(async () => fireEvent.keyDown(get('path-input'), { key }));
const typePath = (value: string) => fireEvent.change(get('path-input'), { target: { value } });
const rows = () => screen.queryAllByTestId(/^directory-picker-row-/).map((row) => row.textContent);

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

beforeEach(() => {
  browse.mockReset().mockResolvedValue([]);
  useRecentDirectories.setState({ paths: [] });
});

afterEach(() => act(() => useDirectoryPicker.getState().resolve(null)));

it('picks a directory listed under home once its row is selected, then closes', async () => {
  const { picked } = await open();
  expect(screen.getByRole('dialog')).toHaveAccessibleName('Add folder on this Mac');
  expect(browse).toHaveBeenCalledExactlyOnceWith(31415, '~', { includeFiles: false });
  expect(query('recent')).toBeNull();
  expect(get('confirm')).toHaveAttribute('aria-disabled', 'true');
  expect(get('confirm').textContent).toBe('Add folder');

  await click(get(`row-${PROJ}`));
  expect(get('selected-path').textContent).toBe(PROJ);
  expect(get('path-input')).toHaveValue('~');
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
  expect(query('recent')).toBeNull();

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
  expect(get('selected-path')).toHaveTextContent('/denied');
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
  ['a pasted path', ' /srv/code ', '/srv/code'],
  ['a path under home, made absolute', '~/code', '/Users/me/code'],
])('selects the folder opened from %s, even one that lists no folders', async (_name, typed, picks) => {
  const { picked } = await open();
  typePath(typed);
  await press('Enter');
  expect(get('empty')).toHaveTextContent('No folders here.');
  expect(get('selected-path').textContent).toBe(picks);
  await click(get('confirm'));
  await expect(picked).resolves.toBe(picks);
});

it('never offers the open folder as a file, and says when it is empty', async () => {
  await open([], 'file');
  expect(get('empty')).toHaveTextContent('This folder is empty.');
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

it('browses any root typed into the path crumb and reports one it cannot open', async () => {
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
  expect(get('path-input')).toHaveValue('/Users/me/other');
  expect(query('error')).toBeNull();
  expect(query('recent')).toBeNull();
});

it('Escape reverts an edited path crumb first, and closes the picker only from a clean one', async () => {
  const { picked } = await open();
  const elsewhere = vi.fn();
  document.addEventListener('keydown', elsewhere, { capture: true });
  typePath('/Users/me/typo');
  await press('Escape');
  document.removeEventListener('keydown', elsewhere, { capture: true });
  expect(get('path-input')).toHaveValue('~');
  expect(elsewhere).not.toHaveBeenCalled();
  await press('Escape');
  await expect(picked).resolves.toBeNull();
  expect(query('path-input')).toBeNull();
});

it('picks a recent directory in one click and moves it to the front', async () => {
  useRecentDirectories.setState({ paths: ['/Users/me/alpha', '/Users/me/beta'] });
  const { picked } = await open();
  await click(get('recent-/Users/me/beta'));
  await expect(picked).resolves.toBe('/Users/me/beta');
  expect(useRecentDirectories.getState().paths).toEqual(['/Users/me/beta', '/Users/me/alpha']);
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
  await user.click(get('path-input'));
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
    expect(query('recent')).toBeNull();
    await click(get('row-/srv/on-worker'));
    await click(get('confirm'));
    await expect(picked).resolves.toBe('/srv/on-worker');
    expect(useRecentDirectories.getState().paths).toEqual(['/Users/me/local-only']);
  } finally {
    act(() => setActiveDaemon(previous));
  }
});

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
