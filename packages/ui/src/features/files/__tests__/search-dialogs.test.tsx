import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { useFilesStore } from '@/store/files';
import { SpotlightPalette } from '@/features/palette/SpotlightPalette';
import { FindResults } from '../FindResults';
import { useFindInFiles } from '../use-find-in-files';
import { useFileSearch } from '../use-file-search';

const { searchFiles, searchContent, emit, identity } = vi.hoisted(() => ({
  identity: { current: {} as { projectId: string; chatId?: string; draftFolder?: string } },
  searchFiles: vi.fn(),
  searchContent: vi.fn(),
  emit: vi.fn(),
}));
vi.mock('@/lib/api/git', () => ({ getGitStatus: async () => [] }));
vi.mock('@/lib/api/files', () => ({ searchFiles, searchContent }));
vi.mock('@/store/surface-intents', () => ({ emitSurfaceIntent: emit, onSurfaceIntent: () => () => {} }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => identity.current,
}));

const found = (path: string) => ({ name: path.split('/').pop()!, path, type: 'file', exact: false });
const debounce = () => act(() => vi.advanceTimersByTimeAsync(300));
const search = async (id: string, value: string) => {
  fireEvent.change(screen.getByTestId(id), { target: { value } });
  await debounce();
};

/** Makes the next call of `api` hang until the returned function settles it. */
function hold(api: typeof searchFiles) {
  let settle!: (results: object[]) => void;
  api.mockReturnValueOnce(new Promise((resolve) => (settle = resolve)));
  return (results: object[]) => act(async () => settle(results));
}

beforeEach(() => {
  vi.useFakeTimers();
  searchFiles.mockReset();
  searchContent.mockReset();
  emit.mockReset();
  identity.current = { projectId: 'proj-1', chatId: 'chat-1' };
  useFilesStore.setState({ pickerOpen: false });
});

afterEach(() => vi.useRealTimers());

describe('SpotlightPalette', () => {
  const type = (value: string) => search('file-picker-input', value);
  const press = (key: string) => fireEvent.keyDown(screen.getByTestId('file-picker-input'), { key });
  const rows = () => screen.queryAllByTestId(/^file-picker-row-/);
  const selected = () => rows().findIndex((row) => row.getAttribute('aria-selected') === 'true');

  beforeEach(async () => {
    render(<SpotlightPalette />);
    expect(screen.queryByTestId('file-picker-dialog')).toBeNull();
    await act(async () => useFilesStore.getState().setPickerOpen(true));
  });

  it('searches from the first character and opens the result clicked', async () => {
    expect(screen.getByText('Type to search files')).toBeInTheDocument();
    expect(screen.queryByText('No matching files')).toBeNull();
    searchFiles.mockResolvedValue([found('App.tsx'), found('src/ui/App.tsx')]);
    await type('A');
    expect(searchFiles).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1', 'A', 'chat-1');
    expect(rows().map((row) => row.textContent)).toEqual(['App.tsx.', 'App.tsxsrc/ui']);
    fireEvent.click(rows()[1]!);
    expect(emit).toHaveBeenCalledExactlyOnceWith({ type: 'open-file', path: 'src/ui/App.tsx', resolved: true });
    expect(useFilesStore.getState().pickerOpen).toBe(false);
  });

  it('opens the selected row on Enter, back at the first one when the results change', async () => {
    searchFiles.mockResolvedValueOnce([found('a.ts'), found('b.ts'), found('c.ts')]);
    await type('a');
    expect(selected()).toBe(0);
    press('ArrowDown');
    expect(selected()).toBe(1);
    searchFiles.mockResolvedValueOnce([found('only.ts')]);
    await type('o');
    expect(selected()).toBe(0);
    searchFiles.mockResolvedValueOnce([found('x.ts'), found('y.ts')]);
    await type('b');
    expect(selected()).toBe(0);
    press('ArrowDown');
    press('Enter');
    expect(emit).toHaveBeenCalledExactlyOnceWith({ type: 'open-file', path: 'y.ts', resolved: true });
    expect(useFilesStore.getState().pickerOpen).toBe(false);
  });

  it('says when the search failed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    searchFiles.mockRejectedValueOnce(new Error('offline'));
    await type('zzz');
    expect(screen.getByText('Couldn’t search')).toBeInTheDocument();
    expect(screen.queryByText('No matching files')).toBeNull();
  });

  it('with no match, Enter does nothing and Escape closes', async () => {
    searchFiles.mockResolvedValueOnce([]);
    await type('zzz');
    expect(screen.getByText('No matching files')).toBeInTheDocument();
    press('Enter');
    expect(emit).not.toHaveBeenCalled();
    expect(useFilesStore.getState().pickerOpen).toBe(true);
    press('Escape');
    expect(useFilesStore.getState().pickerOpen).toBe(false);
  });
});

it('useFileSearch waits for two characters by default and drops a response that lands after the query shrinks', async () => {
  const { result, rerender } = renderHook(({ q }) => useFileSearch(31415, 'proj-1', undefined, undefined, q), {
    initialProps: { q: 'a' },
  });
  await debounce();
  expect(searchFiles).not.toHaveBeenCalled();
  const settle = hold(searchFiles);
  rerender({ q: 'aa' });
  await debounce();
  expect(searchFiles).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1', 'aa', undefined);
  expect(result.current.loading).toBe(true);
  rerender({ q: 'a' });
  await debounce();
  await settle([found('a.ts')]);
  expect(result.current).toMatchObject({ results: [], failed: false, searched: false, loading: false });
});

describe('the search of Files', () => {
  const hit = (file: string, line: number, column = 4, text = 'let foo = foo') => ({ file, line, column, text });
  const Find = (props: { query: string; folder?: string; draftFolder?: string }) => (
    <FindResults find={useFindInFiles({ port: 42100, projectId: 'p', folder: null, ...props })} />
  );
  const rows = () =>
    screen.queryAllByTestId(/^files-(match|line)-/).map((row) => row.dataset.testid!.replace(/^files-/, ''));

  beforeEach(() => {
    searchFiles.mockResolvedValue([]);
    searchContent.mockResolvedValue([]);
  });

  it('lists file names first, then each line with the word once, and opens a line at its 0-based position', async () => {
    searchFiles.mockResolvedValue([found('src/foo.ts')]);
    searchContent.mockResolvedValue([hit('src/a.ts', 10, 5), hit('src/a.ts', 10, 11), hit('b.ts', 2)]);
    render(<Find query="foo" />);
    await debounce();
    expect(rows()).toEqual(['match-src/foo.ts', 'line-src/a.ts:10', 'line-b.ts:2']);
    expect(searchContent).toHaveBeenCalledExactlyOnceWith(42100, 'p', 'foo', '.', {});
    fireEvent.click(screen.getByRole('button', { name: 'a.ts, line 10: let foo = foo' }));
    expect(emit).toHaveBeenCalledExactlyOnceWith({
      type: 'open-file',
      path: 'src/a.ts',
      resolved: true,
      line: 9,
      character: 4,
    });
  });

  it('shows a match far along a line', async () => {
    const text = `  ${'x'.repeat(80)}foo()`;
    searchContent.mockResolvedValue([hit('a.ts', 1, 83, text)]);
    render(<Find query="foo" />);
    await debounce();
    expect(screen.getByTestId('files-line-a.ts:1')).toHaveTextContent('1…xxxxxxxxfoo()');
  });

  it('looks only in the folder it is limited to', async () => {
    searchFiles.mockResolvedValue([found('src/foo.ts'), found('srcs/foo.ts'), found('src/sub/foo.ts')]);
    render(<Find query="foo" folder="src" />);
    await debounce();
    expect(rows()).toEqual(['match-src/foo.ts', 'match-src/sub/foo.ts']);
    expect(searchContent.mock.lastCall?.[3]).toBe('src');
  });

  it('says when a folder’s files may be missing from the names, and not that there are none', async () => {
    searchFiles.mockResolvedValue(Array.from({ length: 200 }, (_, i) => found(`lib/${i}/index.ts`)));
    render(<Find query="index" folder="src" />);
    await debounce();
    expect(rows()).toEqual([]);
    expect(screen.getByText('Too many files match. Type more of the name.')).toBeVisible();
    expect(screen.queryByText(/^No file has/)).toBeNull();
  });

  it('keeps the marked name when the text arrives below it, and starts at the top for the next word', async () => {
    const Keys = ({ query }: { query: string }) => {
      const find = useFindInFiles({ port: 42100, projectId: 'p', folder: null, query });
      return (
        <>
          <input aria-label="Find" onKeyDown={find.handleKeyDown} />
          <FindResults find={find} />
        </>
      );
    };
    const press = (key: string) => fireEvent.keyDown(screen.getByLabelText('Find'), { key });
    const opened = () => emit.mock.lastCall?.[0].path;
    Element.prototype.scrollIntoView ??= () => {};
    searchFiles.mockResolvedValue([found('a.ts'), found('b.ts'), found('c.ts')]);
    const settle = hold(searchContent);
    const { rerender } = render(<Keys query="foo" />);
    press('ArrowDown');
    await debounce();
    press('ArrowDown');
    press('ArrowDown');
    await settle([hit('d.ts', 1)]);
    press('Enter');
    expect(opened()).toBe('c.ts');
    rerender(<Keys query="food" />);
    await debounce();
    press('Enter');
    expect(opened()).toBe('a.ts');
  });

  it('shows the names while the text is still searched, then says why that failed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    searchFiles.mockResolvedValue([found('foo.ts')]);
    let fail!: () => void;
    searchContent.mockReturnValueOnce(new Promise((_, reject) => (fail = () => reject(new Error('offline')))));
    render(<Find query="foo" />);
    await debounce();
    expect(rows()).toEqual(['match-foo.ts']);
    expect(screen.getByText('Searching…')).toBeVisible();
    await act(async () => fail());
    expect(screen.getByText('Couldn’t search the text')).toBeVisible();
    searchContent.mockResolvedValue([hit('a.ts', 1)]);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Retry' })));
    expect(rows()).toEqual(['match-foo.ts', 'line-a.ts:1']);
  });

  it('hides the hits of the folder picked before as soon as another is picked', async () => {
    searchContent.mockResolvedValueOnce([hit('a.ts', 1)]).mockReturnValue(new Promise(() => {}));
    const { rerender } = render(<Find query="foo" draftFolder="/src/web" />);
    await debounce();
    expect(rows()).toEqual(['line-a.ts:1']);
    rerender(<Find query="foo" draftFolder="/src/api" />);
    expect(rows()).toEqual([]);
    expect(screen.getByText('Searching…')).toBeInTheDocument();
  });

  it('searches the text from two characters', async () => {
    const { rerender } = render(<Find query="f" />);
    await debounce();
    expect(searchContent).not.toHaveBeenCalled();
    expect(screen.getByText('No file has this in its name')).toBeInTheDocument();
    rerender(<Find query="fo" />);
    await debounce();
    expect(screen.getByText('No file has this in its name or its text')).toBeInTheDocument();
  });
});
