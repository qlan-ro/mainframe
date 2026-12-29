import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { TooltipProvider } from '@/components/ui/tooltip';
import { TruncatedWithTooltip } from '@/components/ui/truncated-with-tooltip';
import { getFileTree, type FileTreeEntry } from '@/lib/api/files';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { FileTreeNode } from '../FileTreeNode';
import { useFolderListings } from '../use-folder-listings';

vi.mock('@/lib/api/files', () => ({ getFileTree: vi.fn() }));
vi.mock('@/store/surface-intents', () => ({ emitSurfaceIntent: vi.fn() }));
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => true }));

const entries: FileTreeEntry[] = [
  { name: 'src', path: 'src', type: 'directory' },
  { name: 'index.ts', path: 'index.ts', type: 'file' },
];
// Vitest stubs CSS imports; load the stylesheet for computed-style assertions.
const style = document.createElement('style');
style.textContent = readFileSync('src/features/files/file-tree.css', 'utf8');

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const hover = (name: string) => fireEvent.pointerMove(screen.getByText(name), { pointerType: 'mouse' });
const leave = (name: string) => fireEvent.pointerLeave(screen.getByText(name), { pointerType: 'mouse' });
const hint = () => screen.queryByRole('tooltip');
const child = () => screen.queryByTestId('file-tree-row-src/child.ts');
const pointerEvents = () =>
  [hint()!, hint()!.closest('[data-radix-popper-content-wrapper]')!].map((el) => getComputedStyle(el).pointerEvents);

beforeEach(() => {
  vi.useFakeTimers();
  document.head.append(style);
  vi.mocked(getFileTree).mockResolvedValue([{ name: 'child.ts', path: 'src/child.ts', type: 'file' }]);
  vi.mocked(emitSurfaceIntent).mockClear();
  const Rows = () => {
    const folders = useFolderListings({ port: 1, projectId: 'p', draftFolder: undefined });
    const shared = { folders, base: '/workspace', depth: 0, reveal: null, visible: true, activeFilePath: null };
    const menu = { statuses: new Map(), onFindInFolder: () => {}, onRefresh: () => {} };
    return entries.map((entry) => <FileTreeNode key={entry.path} entry={entry} {...shared} {...menu} />);
  };
  render(<Rows />, { wrapper: TooltipProvider });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it.each([
  ['src', 'index.ts'],
  ['index.ts', 'src'],
])(
  'waits once for the full path of %s, then follows the pointer along the rows without catching it',
  async (name, other) => {
    hover(other);
    await advance(300);
    leave(other);
    hover(name);
    await advance(499);
    expect(hint()).toBeNull();
    await advance(1);
    expect(hint()).toHaveTextContent(`/workspace/${name}`);
    expect(screen.getByText(name)).toHaveAttribute('aria-describedby', hint()!.id);
    expect(pointerEvents()).toEqual(['none', 'none']);
    expect(hint()!.querySelector('svg')).toHaveClass('pointer-events-none');

    leave(name);
    expect(hint()).toBeNull();
    hover(other);
    await advance(0);
    expect(hint()).toHaveTextContent(`/workspace/${other}`);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(hint()).toBeNull();
  },
);

it('leaves other tooltips interactive', async () => {
  render(<TruncatedWithTooltip text="label" tooltip="More information" />);
  hover('label');
  await advance(500);
  expect(pointerEvents()).toEqual(['auto', 'auto']);
});

it('a row acts on the first click with its hint closed or open, and the click closes the hint', async () => {
  const click = async (name: string) => {
    fireEvent.click(screen.getByText(name));
    await advance(0);
    expect(hint()).toBeNull();
  };
  const openHint = async (name: string) => {
    leave(name);
    hover(name);
    await advance(500);
    expect(hint()).toBeInTheDocument();
  };
  await click('src');
  expect(child()).toBeInTheDocument();
  await openHint('src');
  await click('src');
  expect(child()).toBeNull();
  await openHint('src');
  await click('src');
  expect(child()).toBeInTheDocument();

  await click('index.ts');
  await openHint('index.ts');
  await click('index.ts');
  const opened = { type: 'open-file', resolved: true, mode: 'preview', path: 'index.ts' };
  expect(vi.mocked(emitSurfaceIntent).mock.calls).toEqual([[opened], [opened]]);
});

it('rows, not their labels, are tab stops that Enter and Space activate', async () => {
  vi.useRealTimers();
  const user = userEvent.setup();
  await user.tab();
  expect(screen.getByTestId('file-tree-row-src')).toHaveFocus();
  await user.keyboard('{Enter}');
  await screen.findByTestId('file-tree-row-src/child.ts');
  await user.keyboard(' ');
  expect(child()).toBeNull();
  await user.tab();
  expect(screen.getByTestId('file-tree-row-index.ts')).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(emitSurfaceIntent).toHaveBeenCalledExactlyOnceWith({
    type: 'open-file',
    resolved: true,
    mode: 'preview',
    path: 'index.ts',
  });
});
