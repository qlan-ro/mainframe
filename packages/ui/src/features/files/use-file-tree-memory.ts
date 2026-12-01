import { useCallback, useContext, useEffect, useState, createContext } from 'react';
import type { FileTreeEntry } from '@/lib/api/files';
import { useFileTreeMemory } from '@/store/file-tree-memory';
import { isAncestorOf } from './file-tree-utils';

export const FileTreeMemoryRoot = createContext<string | undefined>(undefined);

export function useFolderExpansion(path: string) {
  const root = useContext(FileTreeMemoryRoot);
  const [localOpen, setLocalOpen] = useState(false);
  const savedOpen = useFileTreeMemory((s) => s.roots.find(([key]) => key === root)?.[1].expanded.includes(path));
  const update = useFileTreeMemory((s) => s.update);
  const setOpen = useCallback(
    (open: boolean) => {
      if (root === undefined) {
        setLocalOpen(open);
        return;
      }
      update(root, (previous) => ({
        ...previous,
        expanded: open
          ? [...previous.expanded.filter((item) => item !== path), path].slice(-500)
          : previous.expanded.filter((item) => item !== path && !isAncestorOf(path, item)),
      }));
    },
    [path, root, update],
  );
  return [root === undefined ? localOpen : (savedOpen ?? false), setOpen] as const;
}

export function usePruneFileTreeListing(parent: string, entries: FileTreeEntry[] | null | undefined) {
  const root = useContext(FileTreeMemoryRoot);
  const update = useFileTreeMemory((s) => s.update);
  useEffect(() => {
    if (root === undefined || !entries) return;
    const prefix = parent === '.' ? '' : parent + '/';
    const folders = new Set(entries.filter((entry) => entry.type === 'directory').map((entry) => entry.path));
    update(root, (previous) => {
      const expanded = previous.expanded.filter((path) => {
        if (!path.startsWith(prefix)) return true;
        const child = path.slice(prefix.length).split('/')[0];
        return folders.has(prefix + child);
      });
      return expanded.length === previous.expanded.length ? previous : { ...previous, expanded };
    });
  }, [root, parent, entries, update]);
}
