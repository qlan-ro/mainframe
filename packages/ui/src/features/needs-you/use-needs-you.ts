import { useAutomationNews } from '../automations/data/use-automation-news';
import { useMemo } from 'react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useAutomationsStore } from '../automations/data/use-automations-store';
import { boundProject, useSharedWork } from '../cloud/workspace';
import { useApprovedOn, useWaitingRequests } from '../credentials/requests';
import { usePendingProposals } from '../projects/consults/use-pending-proposals';
import { useOwnDrafts } from '../projects/page/drafts';
import { useSharedLibraries } from '../projects/page/shared-library';
import { useMoves, useStoppedMoves } from '../session-moves/moves';
import { useWaitingHandOffs } from '../session-moves/waiting-hand-offs';
import { useWaitingBotChats } from '../shared-bots/listed-chats';
import { useThreadItems } from '../sessions/runtime/use-thread-items';
import { useWorkerSessions } from '../sessions/runtime/worker-sessions';
import { threadItemsToSessionItems } from '../sessions/view-model/chat-to-thread-custom';
import { listedThreadItemsToSessionItems } from '../sessions/view-model/task-chats';
import { needsYou, waitingElsewhere, type NeedsYouItem } from './needs-you';

/** What waits for this person: in every project of this worker, in every shared one, in sessions on other workers and with shared bots. */
export function useNeedsYou(): NeedsYouItem[] {
  const threads = useThreadItems();
  const workers = useWorkerSessions((s) => s.workers);
  const interactions = useAutomationsStore((s) => s.interactions);
  const agents = useAutomationNews((s) => s.asking);
  const work = useSharedWork();
  const { libraries } = useSharedLibraries();
  const handOffs = useWaitingHandOffs();
  const projects = work?.snapshot?.projects ?? [];
  const botChats = useWaitingBotChats();
  const proposals = usePendingProposals();
  const credentials = useWaitingRequests();
  const approveOn = useApprovedOn();
  // Only a draft taken from a shared project can fall behind it.
  const { drafts } = useOwnDrafts(projects.flatMap((p) => (work && boundProject(work.account, p)) ?? []));
  const sessions = useMemo(() => listedThreadItemsToSessionItems(threads), [threads]);
  const loaded = useMemo(() => threadItemsToSessionItems(threads), [threads]);
  const byChat = useMoves((s) => s.byChat);
  const stoppedOf = useStoppedMoves();
  const active = getActiveDaemon().id;
  const elsewhere = waitingElsewhere(workers, active, Object.values(byChat));
  const issues = work?.snapshot?.issues;
  return needsYou({
    sessions,
    loaded,
    stoppedOf,
    elsewhere,
    botChats,
    interactions,
    agents,
    projects,
    issues,
    libraries,
    handOffs,
    proposals,
    credentials,
    approveOn,
    drafts,
  });
}
