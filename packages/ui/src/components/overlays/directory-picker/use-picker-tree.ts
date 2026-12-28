/**
 * use-picker-tree — browse/tree state for the DirectoryPickerModal.
 *
 * Owns the flat tree, the current browse root, the selection, and the loading /
 * error flags, and exposes `navigate` (re-seed the tree at any absolute path —
 * this is what unlocks paste + roots outside `~`), `toggle` (lazy child expand),
 * and `select`. In directory mode an opened root is the selection until a row is
 * picked. A new root can contain the same folder, so guard child listings too.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { rememberHome } from '@/features/projects/home-folder';
import { workerApi } from '@/features/projects/placement/worker-client';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { browseFilesystem, openFolder } from '@/lib/api/files';
import type { PickRequest } from '@/features/files/use-directory-picker';
import { type FlatNode, type FlatTree, EMPTY_TREE, buildTree } from './picker-tree-model';

export const HOME_PATH = '~';

export interface PickerTree {
  tree: FlatTree;
  rootPath: string;
  selectedPath: string | null;
  selectedType: 'file' | 'directory' | null;
  rootError: string | null;
  loading: boolean;
  navigate: (path: string) => void;
  toggle: (node: FlatNode) => void;
  retry: (node: FlatNode) => void;
  select: (node: FlatNode) => void;
}

export function usePickerTree(port: number, pending: PickRequest | null): PickerTree {
  const [tree, setTree] = useState<FlatTree>(EMPTY_TREE);
  const [rootPath, setRootPath] = useState<string>(HOME_PATH);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [selectedType, setSelectedType] = useState<'file' | 'directory' | null>(null);
  const [rootError, setRootError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const children = useRef(new Map<string, symbol>());
  const seqRef = useRef(0);
  const treeRef = useRef(tree);
  treeRef.current = tree;

  const includeFiles = pending?.mode === 'file';

  const workerId = pending?.workerId;
  const navigate = useCallback(
    (target: string) => {
      const trimmed = target.trim();
      if (!trimmed) return;
      children.current.clear();
      const seq = ++seqRef.current;
      setRootPath(trimmed);
      setTree(EMPTY_TREE);
      setSelectedPath(null);
      setSelectedType(null);
      setLoading(true);
      setRootError(null);
      const listing = workerId
        ? workerApi(workerId).then(({ folders }) => folders.openFolder(0, trimmed, { includeFiles }))
        : openFolder(port, trimmed, { includeFiles });
      listing
        .then(({ path, entries }) => {
          if (seq !== seqRef.current) return;
          setLoading(false);
          if (trimmed === HOME_PATH && !includeFiles) rememberHome(workerId ?? getActiveDaemon().id, path);
          if (!includeFiles) {
            // The daemon's path, not the typed one: a project stored as `~/code` cannot be opened.
            setSelectedPath(path);
            setSelectedType('directory');
          }
          setTree(buildTree(entries, 0));
        })
        .catch((err) => {
          if (seq !== seqRef.current) return;
          setLoading(false);
          console.warn('[directory-picker] browse failed', err);
          setRootError(`Couldn't open "${trimmed}". Check the path and try again.`);
        });
    },
    [port, includeFiles, workerId],
  );

  // Seed on open; reset on close. Bumping seqRef invalidates any in-flight browse.
  useEffect(() => {
    if (pending) return navigate(HOME_PATH);
    seqRef.current++;
    setTree(EMPTY_TREE);
    setRootPath(HOME_PATH);
    setSelectedPath(null);
    setSelectedType(null);
    setRootError(null);
    setLoading(false);
  }, [pending, navigate]);

  const select = useCallback((node: FlatNode) => {
    setSelectedPath(node.entry.path);
    setSelectedType(node.entry.type);
  }, []);

  const patch = useCallback((path: string, change: (node: FlatNode) => Partial<FlatNode>) => {
    setTree((prev) => {
      const existing = prev.nodes.get(path);
      if (!existing) return prev;
      const next = new Map(prev.nodes);
      next.set(path, { ...existing, ...change(existing) });
      return { ...prev, nodes: next };
    });
  }, []);

  const loadChildren = useCallback(
    (path: string) => {
      const seq = seqRef.current;
      const request = Symbol();
      children.current.set(path, request);
      browseFilesystem(port, path, { includeFiles })
        .then((entries) => {
          if (seq !== seqRef.current || children.current.get(path) !== request) return;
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
          if (seq !== seqRef.current || children.current.get(path) !== request) return;
          console.warn('[directory-picker] child browse failed', err);
          patch(path, () => ({ childrenPaths: [], loadError: true }));
        });
    },
    [port, includeFiles, patch],
  );

  const toggle = useCallback(
    ({ entry: { path } }: FlatNode) => {
      patch(path, (node) => ({ expanded: !node.expanded }));
      const current = treeRef.current.nodes.get(path);
      if (current && !current.expanded && current.childrenPaths === null) loadChildren(path);
    },
    [patch, loadChildren],
  );

  const retry = useCallback(
    ({ entry: { path } }: FlatNode) => {
      patch(path, () => ({ childrenPaths: null, loadError: false }));
      loadChildren(path);
    },
    [patch, loadChildren],
  );

  return { tree, rootPath, selectedPath, selectedType, rootError, loading, navigate, toggle, retry, select };
}
