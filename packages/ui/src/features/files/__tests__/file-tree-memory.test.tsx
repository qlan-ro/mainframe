import { afterEach, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useFileTreeMemory } from '@/store/file-tree-memory';
import { FileTreeMemoryRoot, useFolderExpansion } from '../use-file-tree-memory';

afterEach(() => {
  useFileTreeMemory.setState({ roots: [] });
});

it('keeps an ancestor open when expanding beyond the saved path cap', () => {
  const expanded = ['src', ...Array.from({ length: 499 }, (_, i) => 'src/dir' + i)];
  const { result } = renderHook(
    () => ({
      ancestor: useFolderExpansion('src'),
      child: useFolderExpansion('src/new'),
    }),
    { wrapper: ({ children }) => <FileTreeMemoryRoot value="root">{children}</FileTreeMemoryRoot> },
  );
  act(() => useFileTreeMemory.getState().update('root', () => ({ expanded, scrollTop: 0 })));
  act(() => result.current.child[1](true));
  expect(result.current.ancestor[0]).toBe(true);
  expect(result.current.child[0]).toBe(true);
  const saved = JSON.parse(localStorage.getItem('mf:file-tree-memory')!).state.roots[0][1].expanded;
  expect(saved).toHaveLength(500);
  expect(saved).toContain('src');
  expect(saved).toContain('src/new');
  expect(saved).not.toContain('src/dir0');
});

it('evicts the least recently updated root when saving the 51st root', () => {
  const { update } = useFileTreeMemory.getState();
  for (let i = 0; i < 50; i++) update('root' + i, () => ({ expanded: ['src'], scrollTop: 0 }));
  update('root0', (previous) => ({ ...previous, scrollTop: 1 }));
  update('root50', () => ({ expanded: ['src'], scrollTop: 0 }));
  expect(useFileTreeMemory.getState().roots.map(([root]) => root)).toEqual([
    'root50',
    'root0',
    ...Array.from({ length: 48 }, (_, i) => 'root' + (49 - i)),
  ]);
});
