import { useMemo } from 'react';
import { useAutomationsStore } from '../automations/data/use-automations-store';
import { useThreadItems } from '../sessions/runtime/use-thread-items';
import { listedThreadItemsToSessionItems } from '../sessions/view-model/task-chats';
import { needsYou, type NeedsYouItem } from './needs-you';

/** What waits for this person across every project on this worker. */
export function useNeedsYou(): NeedsYouItem[] {
  const threads = useThreadItems();
  const interactions = useAutomationsStore((s) => s.interactions);
  return useMemo(() => needsYou(listedThreadItemsToSessionItems(threads), interactions), [threads, interactions]);
}
