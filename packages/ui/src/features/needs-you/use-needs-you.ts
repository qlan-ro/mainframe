import { useMemo } from 'react';
import { useAutomationsStore } from '../automations/data/use-automations-store';
import { boundProject, useSharedWork } from '../cloud/workspace';
import { useOwnDrafts } from '../projects/page/drafts';
import { useSharedLibraries } from '../projects/page/shared-library';
import { useThreadItems } from '../sessions/runtime/use-thread-items';
import { listedThreadItemsToSessionItems } from '../sessions/view-model/task-chats';
import { needsYou, type NeedsYouItem } from './needs-you';

/** What waits for this person across every project on this worker and every shared one. */
export function useNeedsYou(): NeedsYouItem[] {
  const threads = useThreadItems();
  const interactions = useAutomationsStore((s) => s.interactions);
  const work = useSharedWork();
  const { libraries } = useSharedLibraries();
  const projects = work?.snapshot?.projects ?? [];
  // Only a draft taken from a shared project can fall behind it.
  const { drafts } = useOwnDrafts(projects.flatMap((p) => (work && boundProject(work.account, p)) ?? []));
  const sessions = useMemo(() => listedThreadItemsToSessionItems(threads), [threads]);
  return needsYou({ sessions, interactions, projects, issues: work?.snapshot?.issues, libraries, drafts });
}
