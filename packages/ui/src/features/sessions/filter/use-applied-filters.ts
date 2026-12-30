import { useMemo } from 'react';
import { useSessionFilters } from '@/store/session-filters';
import { useActiveWorkerId } from '../../projects/placement/worker-client';
import { useIsDeleted } from '../../undo-delete/pending';
import { useDaemonPort } from '../runtime/daemon-port-context';
import { useLinkedChats } from '../sidebar/linked-chats';
import { useTagRegistryStore } from '../tags/use-tag-registry';
import { filterNames, type AppliedFilters } from './sidebar-filters';

/** The filters in force. A tag deleted on every worker that had it filters nothing until Undo brings it back. */
export function useAppliedFilters(): AppliedFilters {
  const filters = useSessionFilters();
  const tagDeleted = useIsDeleted('tag');
  const active = useActiveWorkerId();
  const port = useDaemonPort();
  const registered = useTagRegistryStore((s) => s.tagsByPort[port]);
  const sources = useLinkedChats((s) => s.sources);
  return useMemo(() => {
    if (!filters.selectedTags.size) return { ...filters, tagDeleted };
    const elsewhere = Object.values(sources).flatMap(({ rows }) => rows.flatMap((row) => row.session ?? []));
    const workers = [active, ...elsewhere.map(({ workerId }) => workerId)];
    const inUse = (tag: string) =>
      (!tagDeleted(active, tag) && !!registered?.some(({ name }) => name === tag)) ||
      elsewhere.some(({ workerId, item }) => item.custom.tags.includes(tag) && !tagDeleted(workerId, tag));
    const applies = (tag: string) => !workers.some((worker) => tagDeleted(worker, tag)) || inUse(tag);
    return { ...filters, tagDeleted, selectedTags: new Set([...filters.selectedTags].filter(applies)) };
  }, [filters, tagDeleted, active, registered, sources]);
}

export const useSessionsFiltered = () => filterNames(useAppliedFilters()).length > 0;
