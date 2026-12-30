/** The tag popover for a session on another worker, over that worker's own tags. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Tag } from '@qlan-ro/mainframe-types';
import { workerApi } from '../projects/placement/worker-client';
import { useIsDeleted } from '../undo-delete/pending';
import type { WorkerSessionsApi } from '../projects/placement/worker-sessions-api';
import { useWorkerSessions } from './runtime/worker-sessions';
import { setWorkerSessionTags } from './sidebar/worker-session-actions';
import { TagPopover } from './TagPopover';
import type { TagCascadeUpdate } from './tags/build-tag-cascade';
import { useTagPopoverTarget } from './tags/use-tag-popover-target';
import type { TagRegistry } from './tags/use-tag-registry';

function useWorkerTagRegistry(workerId: string): TagRegistry {
  const [listed, setTags] = useState<Tag[]>([]);
  const deleted = useIsDeleted('tag');
  const tags = useMemo(() => listed.filter(({ name }) => !deleted(workerId, name)), [listed, deleted, workerId]);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    try {
      setTags(await (await workerApi(workerId)).sessions.tags.list());
    } catch (error) {
      console.warn('[worker-tags] refresh failed', error);
    } finally {
      setLoading(false);
    }
  }, [workerId]);
  useEffect(() => void refresh(), [refresh]);
  return useMemo(() => {
    const change = async (act: (api: WorkerSessionsApi['tags']) => Promise<unknown>) => {
      await act((await workerApi(workerId)).sessions.tags);
      await refresh();
    };
    return {
      workerId,
      tags,
      loading,
      refresh,
      create: (name, color) => change((api) => api.create(name, color)),
      update: (name, patch) => change((api) => api.update(name, patch)),
      colorOf: (name) => tags.find((tag) => tag.name === name)?.color ?? 'blue',
    };
  }, [workerId, tags, loading, refresh]);
}

export function WorkerTagPopover({ workerId }: { workerId: string }) {
  const target = useTagPopoverTarget((s) => s.target);
  const close = useTagPopoverTarget((s) => s.close);
  const items = useWorkerSessions((s) => s.workers[workerId]?.items);
  const registry = useWorkerTagRegistry(workerId);
  const setTags = useCallback(
    (chatId: string, names: string[]) => setWorkerSessionTags(workerId, chatId, names),
    [workerId],
  );
  const threads = useMemo(
    () => (items ?? []).map(({ id, custom }) => ({ id, custom: { tags: custom.tags } })),
    [items],
  );
  if (!target) return null;
  const cascade = async (updates: TagCascadeUpdate[]) => {
    for (const { id, newTags } of updates) await setTags(id, newTags);
  };
  return (
    <TagPopover
      open
      onClose={close}
      chatId={target.chatId}
      setTags={setTags}
      currentTags={items?.find(({ id }) => id === target.chatId)?.custom.tags ?? target.currentTags}
      anchorRect={target.anchorRect}
      registry={registry}
      threads={threads}
      onCascade={(updates) =>
        void cascade(updates).catch((error: unknown) => console.warn('[worker-tags] retag failed', error))
      }
    />
  );
}
