import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface TreeMemory {
  expanded: string[];
  scrollTop: number;
}

const emptyTreeMemory: TreeMemory = { expanded: [], scrollTop: 0 };

interface FileTreeMemory {
  roots: [string, TreeMemory][];
  update: (root: string, change: (previous: TreeMemory) => TreeMemory) => void;
  clear: (root: string) => void;
}

export const useFileTreeMemory = create<FileTreeMemory>()(
  persist(
    (set, get) => ({
      roots: [],
      update: (root, change) => {
        const { roots } = get();
        const previous = roots.find(([key]) => key === root)?.[1] ?? emptyTreeMemory;
        const next = change(previous);
        if (next === previous) return;
        const updated: FileTreeMemory['roots'] = [[root, next], ...roots.filter(([key]) => key !== root)];
        set({ roots: updated.slice(0, 50) });
      },
      clear: (root) => set(({ roots }) => ({ roots: roots.filter(([key]) => key !== root) })),
    }),
    { name: 'mf:file-tree-memory' },
  ),
);
