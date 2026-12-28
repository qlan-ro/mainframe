import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { useFilesStore } from '@/store/files';
import { useOverlaysStore } from '@/store/overlays';
import { SpotlightPalette } from '@/features/palette/SpotlightPalette';
import { FindInPathModal } from '../FindInPathModal';
import { SearchFiles, useFindFile } from '../FilesList';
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
  useOverlaysStore.setState({ findInPath: null });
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

it('shows search progress while retrying a failed file search', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  searchFiles.mockRejectedValueOnce(new Error('offline'));
  const Search = () => <SearchFiles find={useFindFile({ port: 42100, projectId: 'p', query: 'App' })} />;
  render(<Search />);
  await debounce();
  const settle = hold(searchFiles);
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(screen.getByText('Searching…')).toBeVisible();
  await settle([found('App.tsx')]);
  expect(screen.getByText('App.tsx')).toBeVisible();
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

describe('FindInPathModal', () => {
  const type = (value: string) => search('find-in-path-input', value);
  const hit = { file: 'src/a.ts', line: 10, column: 4, text: 'foo' };
  const row = () => screen.queryByTestId('find-in-path-result-src/a.ts:10:4');

  function open(scopePath: string, scopeType: 'file' | 'directory') {
    const { rerender } = render(<FindInPathModal />);
    expect(screen.queryByTestId('find-in-path-input')).toBeNull();
    act(() => useOverlaysStore.getState().setFindInPath({ scopePath, scopeType }));
    return rerender;
  }

  it('searches a directory, says when that fails, and opens the clicked hit at its 0-based position', async () => {
    open('src', 'directory');
    expect(screen.getByTestId('find-in-path-include-ignored')).toBeInTheDocument();
    searchContent.mockRejectedValueOnce(new Error('daemon error'));
    await type('fo');
    expect(screen.getByTestId('find-in-path-error')).toHaveTextContent('Couldn’t search');
    searchContent.mockResolvedValueOnce([hit]);
    fireEvent.click(screen.getByTestId('find-in-path-retry'));
    await debounce();
    expect(screen.queryByTestId('find-in-path-error')).toBeNull();
    fireEvent.click(row()!);
    expect(emit).toHaveBeenCalledExactlyOnceWith({
      type: 'open-file',
      path: 'src/a.ts',
      resolved: true,
      line: 9,
      character: 3,
    });
    expect(useOverlaysStore.getState().findInPath).toBeNull();
  });

  it('hides the hits of the folder picked before as soon as another is picked', async () => {
    identity.current = { projectId: 'proj-1', draftFolder: '/src/web' };
    const rerender = open('src', 'directory');
    searchContent.mockResolvedValueOnce([hit]).mockReturnValue(new Promise(() => {}));
    await type('foo');
    expect(row()).toBeInTheDocument();
    identity.current = { projectId: 'proj-1', draftFolder: '/src/api' };
    rerender(<FindInPathModal />);
    expect(row()).toBeNull();
    expect(screen.getByText('Searching…')).toBeInTheDocument();
  });

  it('says it is searching until the answer for what is typed arrives, then that nothing matches', async () => {
    open('src', 'directory');
    const settle = hold(searchContent);
    await type('zz');
    expect(screen.getByText('Searching…')).toBeInTheDocument();
    expect(screen.queryByText('No matches')).toBeNull();
    await settle([]);
    expect(screen.getByText('No matches')).toBeInTheDocument();
    expect(screen.queryByText('Searching…')).toBeNull();
  });

  it('searches a file from two characters and drops a response that lands after the query is cleared', async () => {
    open('src/a.ts', 'file');
    expect(screen.queryByTestId('find-in-path-include-ignored')).toBeNull();
    await type('f');
    expect(screen.getByText(/at least 2 characters/)).toBeInTheDocument();
    expect(searchContent).not.toHaveBeenCalled();
    const settle = hold(searchContent);
    await type('fo');
    expect(searchContent).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1', 'fo', 'src/a.ts', { chatId: 'chat-1' });
    await type('');
    await settle([hit]);
    expect(row()).toBeNull();
  });
});
