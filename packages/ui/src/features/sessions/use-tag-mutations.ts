/**
 * Every write the tag popover can make, and the one error line it reports them
 * through.
 *
 * Rename cascades: the daemon rewrites its own tables but broadcasts nothing for
 * the chats it touched, so the loaded threads are re-tagged from here. A deleted
 * tag is hidden from them instead (undo-delete/pending.ts). Recolor never cascades — the color lives in the registry, not on the
 * chat.
 */
import { useCallback, useState } from 'react';
import type { TagColor } from '@qlan-ro/mainframe-types';
import {
  buildTagCascade,
  type ThreadTagSnapshot,
  type TagCascadeUpdate,
} from '@/features/sessions/tags/build-tag-cascade';
import { validateTagName } from '@/features/sessions/tags/validate-tag-name';
import type { TagRegistry } from '@/features/sessions/tags/use-tag-registry';
import { useSessionFilters } from '@/store/session-filters';
import { deleteWithUndo, finishDeletes } from '../undo-delete/delete-with-undo';
import { isGone, nameReturned } from '../undo-delete/pending';

interface TagMutationsArgs {
  chatId: string;
  setTags: (chatId: string, names: string[]) => Promise<unknown>;
  currentTags: string[];
  registry: TagRegistry;
  threads: ThreadTagSnapshot[];
  onCascade: (updates: TagCascadeUpdate[]) => void;
  onReload?: () => void;
}

export interface TagMutations {
  error: string | null;
  clearError: () => void;
  toggle: (name: string) => Promise<void>;
  createAndApply: (name: string) => Promise<void>;
  rename: (from: string, to: string) => Promise<void>;
  recolor: (name: string, color: TagColor) => Promise<void>;
  remove: (name: string) => void;
}

export function useTagMutations({
  chatId,
  setTags,
  currentTags,
  registry,
  threads,
  onCascade,
  onReload,
}: TagMutationsArgs): TagMutations {
  const [error, setError] = useState<string | null>(null);
  const clearError = useCallback(() => setError(null), []);

  const run = useCallback(async (what: string, action: () => Promise<void>): Promise<void> => {
    setError(null);
    try {
      await action();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : `${what} failed`);
      console.warn(`[v2/useTagMutations] ${what} failed`, e);
    }
  }, []);

  const { workerId } = registry;
  /** A tag of that name deleted a moment ago goes for good first, or it would take the new one with it. */
  const claimName = useCallback(
    async (name: string, action: () => Promise<void>) => {
      await finishDeletes(({ kind, worker, key }) => kind === 'tag' && worker === workerId && key === name);
      await action();
      const tag = { kind: 'tag', worker: workerId, key: name } as const;
      const { selectedTags, toggleTag } = useSessionFilters.getState();
      // The old tag may still be picked as a filter that no longer applies.
      if (isGone(tag) && selectedTags.has(name)) toggleTag(name);
      nameReturned(tag);
    },
    [workerId],
  );
  /** Those still on the session, one that waits for its deletion included: Undo brings it back here too. */
  const kept = useCallback(
    () => currentTags.filter((name) => !isGone({ kind: 'tag', worker: workerId, key: name })),
    [currentTags, workerId],
  );

  const cascade = useCallback(
    (from: string, to: string) => {
      const updates = buildTagCascade(threads, from, to);
      if (updates.length > 0) onCascade(updates);
    },
    [threads, onCascade],
  );

  const toggle = useCallback(
    (name: string) =>
      run('Update tags', async () => {
        const next = new Set(kept());
        if (!next.delete(name)) next.add(name);
        await setTags(chatId, [...next]);
        onReload?.();
      }),
    [run, kept, setTags, chatId, onReload],
  );

  const createAndApply = useCallback(
    (name: string) =>
      run('Create', async () => {
        const names = kept();
        await claimName(name, () => registry.create(name, undefined));
        await setTags(chatId, [...names.filter((other) => other !== name), name]);
        onReload?.();
      }),
    [run, registry, setTags, chatId, kept, claimName, onReload],
  );

  const rename = useCallback(
    (from: string, to: string) =>
      run('Rename', async () => {
        if (to === from || validateTagName(to) !== null) return;
        await claimName(to, () => registry.update(from, { rename: to }));
        cascade(from, to);
      }),
    [run, registry, cascade, claimName],
  );

  const recolor = useCallback(
    (name: string, color: TagColor) => run('Recolor', () => registry.update(name, { color })),
    [run, registry],
  );

  const remove = useCallback(
    (name: string) =>
      deleteWithUndo({ kind: 'tag', worker: workerId, scope: '', key: name, title: name, verb: 'Deleted' }),
    [workerId],
  );

  return { error, clearError, toggle, createAndApply, rename, recolor, remove };
}
