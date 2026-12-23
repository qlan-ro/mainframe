import { useMemo } from 'react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useAutomationsStore } from '../automations/data/use-automations-store';
import { boundProject, useSharedWork } from '../cloud/workspace';
import { useWaitingRequests } from '../credentials/requests';
import { usePendingProposals } from '../projects/consults/use-pending-proposals';
import { useOwnDrafts } from '../projects/page/drafts';
import { useSharedLibraries } from '../projects/page/shared-library';
import { useWaitingHandOffs } from '../session-moves/waiting-hand-offs';
import { useThreadItems } from '../sessions/runtime/use-thread-items';
import { useWorkerSessions } from '../sessions/runtime/worker-sessions';
import { linkedByProject, useLinkedChats } from '../sessions/sidebar/linked-chats';
import { listedThreadItemsToSessionItems } from '../sessions/view-model/task-chats';
import { needsYou, waitingBotChats, waitingElsewhere, type NeedsYouItem } from './needs-you';
import { useNoticeItems } from './use-notice-items';

/** What waits for this person: in every project of this worker, in every shared one, in sessions on other workers and with shared bots. */
export function useNeedsYou(): NeedsYouItem[] {
  const threads = useThreadItems();
  const workers = useWorkerSessions((s) => s.workers);
  const linked = useLinkedChats((s) => s.sources);
  const interactions = useAutomationsStore((s) => s.interactions);
  const work = useSharedWork();
  const { libraries } = useSharedLibraries();
  const handOffs = useWaitingHandOffs();
  const projects = work?.snapshot?.projects ?? [];
  const proposals = usePendingProposals();
  const credentials = useWaitingRequests();
  const notices = useNoticeItems(work?.account, projects, libraries);
  // Only a draft taken from a shared project can fall behind it.
  const { drafts } = useOwnDrafts(projects.flatMap((p) => (work && boundProject(work.account, p)) ?? []));
  const sessions = useMemo(() => listedThreadItemsToSessionItems(threads), [threads]);
  const elsewhere = waitingElsewhere(workers, getActiveDaemon().id);
  const issues = work?.snapshot?.issues;
  return needsYou({
    sessions,
    elsewhere,
    bots: waitingBotChats(linkedByProject(linked)),
    interactions,
    projects,
    issues,
    libraries,
    handOffs,
    proposals,
    credentials,
    notices,
    drafts,
  });
}
