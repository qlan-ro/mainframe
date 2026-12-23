/**
 * use-picker-tree — browse/tree state for the DirectoryPickerModal.
 *
 * Owns the flat tree, the current browse root, the selection, and the loading /
 * error flags, and exposes `navigate` (re-seed the tree at any absolute path —
 * this is what unlocks paste + roots outside `~`), `toggle` (lazy child expand),
 * and `select`. A new root can contain the same folder, so guard child listings too.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { browseFilesystem, openDirectory } from '@/lib/api/files';
import type { PickRequest } from '@/features/files/use-directory-picker';
import { type FlatNode, type FlatTree, EMPTY_TREE, buildTree } from './picker-tree-model';

export const HOME_PATH = '~';
const HOME = /^~\/*$/;

/** A typed absolute path stays as typed, so a symlink isn't swapped for its target. */
const folderAt = (typed: string, resolved: string) =>
  HOME.test(typed) ? null : typed.startsWith('/') ? typed : resolved;

export interface PickerTree {
  tree: FlatTree;
  rootPath: string;
  /** The full path of the open folder: null until it opens, and at the home folder it starts in. */
  folder: string | null;
  selectedPath: string | null;
  selectedType: 'file' | 'directory' | null;
  rootError: string | null;
  loading: boolean;
  navigate: (path: string) => void;
  toggle: (node: FlatNode) => void;
  select: (node: FlatNode) => void;
}

export function usePickerTree(port: number, pending: PickRequest | null): PickerTree {
  const [tree, setTree] = useState<FlatTree>(EMPTY_TREE);
  const [rootPath, setRootPath] = useState<string>(HOME_PATH);
  const [folder, setFolder] = useState<string | null>(null);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [selectedType, setSelectedType] = useState<'file' | 'directory' | null>(null);
  const [rootError, setRootError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const seqRef = useRef(0);
  const treeRef = useRef(tree);
  treeRef.current = tree;

  const includeFiles = pending?.mode === 'file';

  const navigate = useCallback(
    (target: string) => {
      const trimmed = target.trim();
      if (!trimmed) return;
      const seq = ++seqRef.current;
      setRootPath(trimmed);
      setFolder(null);
      setTree(EMPTY_TREE);
      setSelectedPath(null);
      setSelectedType(null);
      setLoading(true);
      setRootError(null);
      openDirectory(port, trimmed, { includeFiles })
        .then(({ path, entries }) => {
          if (seq !== seqRef.current) return;
          setLoading(false);
          setFolder(folderAt(trimmed, path));
          setTree(buildTree(entries, 0));
        })
        .catch((err) => {
          if (seq !== seqRef.current) return;
          setLoading(false);
          console.warn('[directory-picker] browse failed', err);
          setRootError(`Couldn't open "${trimmed}". Check the path and try again.`);
        });
    },
    [port, includeFiles],
  );

  // Seed on open; reset on close. Bumping seqRef invalidates any in-flight browse.
  useEffect(() => {
    if (pending) return navigate(HOME_PATH);
    seqRef.current++;
    setTree(EMPTY_TREE);
    setRootPath(HOME_PATH);
    setFolder(null);
    setSelectedPath(null);
    setSelectedType(null);
    setRootError(null);
    setLoading(false);
  }, [pending, navigate]);

  const select = useCallback((node: FlatNode) => {
    setSelectedPath(node.entry.path);
    setSelectedType(node.entry.type);
  }, []);

  const toggle = useCallback(
    (node: FlatNode) => {
      const path = node.entry.path;

      // Optimistically flip the expanded flag (O(1) patch).
      setTree((prev) => {
        const existing = prev.nodes.get(path);
        if (!existing) return prev;
        const next = new Map(prev.nodes);
        next.set(path, { ...existing, expanded: !existing.expanded });
        return { ...prev, nodes: next };
      });

      // Lazy-load children on first expand (children not yet fetched).
      const current = treeRef.current.nodes.get(path);
      if (!current || current.expanded || current.childrenPaths !== null) return;

      const seq = seqRef.current;
      browseFilesystem(port, path, { includeFiles })
        .then((entries) => {
          if (seq !== seqRef.current) return;
          setTree((prev) => {
            const target = prev.nodes.get(path);
            if (!target) return prev;
            const childrenPaths = entries.map((e) => e.path);
            const next = new Map(prev.nodes);
            for (const e of entries) {
              next.set(e.path, {
                entry: e,
                childrenPaths: null,
                expanded: false,
                loadError: false,
                depth: target.depth + 1,
              });
            }
            next.set(path, { ...target, childrenPaths, loadError: false });
            return { ...prev, nodes: next };
          });
        })
        .catch((err) => {
          if (seq !== seqRef.current) return;
          console.warn('[directory-picker] child browse failed', err);
          setTree((prev) => {
            const target = prev.nodes.get(path);
            if (!target) return prev;
            const next = new Map(prev.nodes);
            next.set(path, { ...target, childrenPaths: [], loadError: true });
            return { ...prev, nodes: next };
          });
        });
    },
    [port, includeFiles],
  );

  return { tree, rootPath, folder, selectedPath, selectedType, rootError, loading, navigate, toggle, select };
}
