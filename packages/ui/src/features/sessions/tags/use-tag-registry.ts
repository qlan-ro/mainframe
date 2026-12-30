/**
 * Fetches and manages the tag registry for a given daemon port.
 *
 * Backed by a shared, module-level zustand store keyed by port — every
 * consumer calling `useTagRegistry(port)` for the same port reads and writes
 * the SAME cache. This matters because SessionSidebar (row tag dots) and
 * TagPopoverHost (the recolor panel) each mount their own instance of this
 * hook; before this store existed, they held independent `useState` caches
 * with no cross-invalidation, so recoloring a tag via the popover never
 * repainted the row dot (bug: tag recolor doesn't repaint row dots live).
 *
 * create/update refresh the registry afterwards. A deleted tag is left out at once. `colorOf`
 * returns a best-effort color for a tag name with a safe 'blue' default so
 * callers never need to guard for undefined. Backed by the Phase 1 tags API
 * client — never re-create that client here.
 */
import { useCallback, useEffect, useMemo } from 'react';
import { create } from 'zustand';
import type { Tag, TagColor } from '@qlan-ro/mainframe-types';
import { listTags, createTag, updateTag } from '../../../lib/api/tags';
import { useActiveWorkerId } from '@/features/projects/placement/worker-client';
import { useIsDeleted } from '@/features/undo-delete/pending';
import { useAfterFirstPaint } from '@/lib/after-first-paint';

export interface TagRegistry {
  /** Whose tags these are. */
  workerId: string;
  tags: Tag[];
  loading: boolean;
  refresh: () => Promise<void>;
  create: (name: string, color?: TagColor) => Promise<void>;
  update: (name: string, patch: { rename?: string; color?: TagColor }) => Promise<void>;
  colorOf: (name: string) => TagColor;
}

const DEFAULT_COLOR: TagColor = 'blue';

// Stable identity for "no tags fetched yet for this port" — a fresh `[]`
// literal in the selector below would change reference on every call and
// loop useSyncExternalStore (zustand) forever re-rendering.
const EMPTY_TAGS: Tag[] = [];

interface TagRegistryStoreState {
  tagsByPort: Record<number, Tag[]>;
  loadingByPort: Record<number, boolean>;
  refresh: (port: number) => Promise<void>;
  /** A refresh, or the one already in flight for `port`: for mounts, never after a mutation. */
  load: (port: number) => Promise<void>;
}

const inFlight = new Map<number, Promise<void>>();

/** Shared cache — see the module doc comment above for why this must NOT be
 *  per-component local state. Exported so tests can reset it between cases. */
export const useTagRegistryStore = create<TagRegistryStoreState>((set, get) => ({
  tagsByPort: {},
  loadingByPort: {},
  refresh: (port: number): Promise<void> => {
    set((s) => ({ loadingByPort: { ...s.loadingByPort, [port]: true } }));
    const request: Promise<void> = listTags(port)
      .then(
        (result) => {
          if (inFlight.get(port) === request) set((s) => ({ tagsByPort: { ...s.tagsByPort, [port]: result } }));
        },
        (err: unknown) => console.warn('[tag-registry] refresh failed', err),
      )
      .finally(() => {
        if (inFlight.get(port) === request) inFlight.delete(port);
        set((s) => ({ loadingByPort: { ...s.loadingByPort, [port]: false } }));
      });
    inFlight.set(port, request);
    return request;
  },
  load: (port: number): Promise<void> => inFlight.get(port) ?? get().refresh(port),
}));

export function useTagRegistry(port: number): TagRegistry {
  const listed = useTagRegistryStore((s) => s.tagsByPort[port] ?? EMPTY_TAGS);
  const workerId = useActiveWorkerId();
  const deleted = useIsDeleted('tag');
  const tags = useMemo(() => listed.filter(({ name }) => !deleted(workerId, name)), [listed, deleted, workerId]);
  const loading = useTagRegistryStore((s) => s.loadingByPort[port] ?? true);
  const storeRefresh = useTagRegistryStore((s) => s.refresh);
  const storeLoad = useTagRegistryStore((s) => s.load);

  const refresh = useCallback((): Promise<void> => storeRefresh(port), [storeRefresh, port]);

  const painted = useAfterFirstPaint();

  // Every consumer loads on mount (or port change); those mounting together share one request.
  useEffect(() => {
    if (!painted) return;
    void storeLoad(port);
  }, [painted, storeLoad, port]);

  const create = useCallback(
    async (name: string, color?: TagColor): Promise<void> => {
      await createTag(port, name, color);
      await refresh();
    },
    [port, refresh],
  );

  const update = useCallback(
    async (name: string, patch: { rename?: string; color?: TagColor }): Promise<void> => {
      await updateTag(port, name, patch);
      await refresh();
    },
    [port, refresh],
  );

  const colorOf = useCallback(
    (name: string): TagColor => tags.find((t) => t.name === name)?.color ?? DEFAULT_COLOR,
    [tags],
  );

  return useMemo(
    () => ({ workerId, tags, loading, refresh, create, update, colorOf }),
    [workerId, tags, loading, refresh, create, update, colorOf],
  );
}
