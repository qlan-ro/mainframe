import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { guardedStorage } from '@/lib/guarded-storage';

interface TreeMemory {
  expanded: string[];
  scrollTop: number;
}

const emptyTreeMemory: TreeMemory = { expanded: [], scrollTop: 0 };

export type FileListChoice = 'all' | 'changes';

interface FileTreeMemory {
  /** Changed or All files, for each place. Until the app closes. */
  choices: Record<string, FileListChoice>;
  choose: (place: string, choice: FileListChoice) => void;
  roots: [string, TreeMemory][];
  update: (root: string, change: (previous: TreeMemory) => TreeMemory) => void;
  clear: (root: string) => void;
}

const expandedIndexes = new WeakMap<string[], Set<string>>();
const savedExpansions = new WeakMap<string[], string[]>();
const rootIndexes = new WeakMap<FileTreeMemory['roots'], Map<string, TreeMemory>>();

export function fileTreeMemoryAt(roots: FileTreeMemory['roots'], root: string) {
  let index = rootIndexes.get(roots);
  if (!index) {
    index = new Map(roots);
    rootIndexes.set(roots, index);
  }
  return index.get(root);
}

export function expandedPaths(paths: string[]) {
  let index = expandedIndexes.get(paths);
  if (!index) {
    index = new Set(paths);
    expandedIndexes.set(paths, index);
  }
  return index;
}

function unsavedAncestors(path: string, open: Set<string>, saved: Set<string>) {
  const chain: string[] = [];
  while (path && !saved.has(path)) {
    if (!open.has(path)) return [];
    chain.push(path);
    const slash = path.lastIndexOf('/');
    path = slash < 0 ? '' : path.slice(0, slash);
  }
  return chain;
}

function savedPaths(paths: string[]) {
  const cached = savedExpansions.get(paths);
  if (cached) return cached;
  const open = expandedPaths(paths);
  const saved = new Set<string>();
  for (let i = paths.length - 1; i >= 0 && saved.size < 500; i--) {
    const chain = unsavedAncestors(paths[i]!, open, saved);
    if (saved.size + chain.length <= 500) {
      for (const path of chain) saved.add(path);
    }
  }
  const expanded = paths.filter((path) => saved.has(path));
  savedExpansions.set(paths, expanded);
  return expanded;
}

export const useFileTreeMemory = create<FileTreeMemory>()(
  persist(
    (set, get) => ({
      choices: {},
      choose: (place, choice) => set(({ choices }) => ({ choices: { ...choices, [place]: choice } })),
      roots: [],
      update: (root, change) => {
        const { roots } = get();
        const previous = fileTreeMemoryAt(roots, root) ?? emptyTreeMemory;
        const next = change(previous);
        if (next === previous) return;
        const updated: FileTreeMemory['roots'] = [[root, next], ...roots.filter(([key]) => key !== root)];
        set({ roots: updated.slice(0, 50) });
      },
      clear: (root) => set(({ roots }) => ({ roots: roots.filter(([key]) => key !== root) })),
    }),
    {
      name: 'mf:file-tree-memory',
      storage: guardedStorage(),
      partialize: ({ roots }): Pick<FileTreeMemory, 'roots'> => ({
        roots: roots.map(([root, tree]) => [root, { ...tree, expanded: savedPaths(tree.expanded) }]),
      }),
    },
  ),
);
