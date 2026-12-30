import type { ProjectBot } from '@qlan-ro/mainframe-types';
import { Lock, Server, Users, type LucideIcon } from 'lucide-react';
import { useShareScope } from '@/features/branch-view/use-share-scope';
import { useKnownCloud } from '@/features/cloud/known';
import { useProjectPeople } from '@/features/cloud/use-project-people';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';

export interface Audience {
  Icon: LucideIcon;
  text: string;
}

/** Whether anyone else is in the project. A shared one whose members are not known yet counts: privacy is worth saying. */
function useHasTeammates(projectId: string | undefined): boolean {
  const people = useProjectPeople(projectId ?? '');
  // A copy on another of this person's workers has no link of its own.
  const scope = useShareScope(projectId);
  const members = useKnownCloud((s) => (scope ? s.known?.members[scope.member]?.list.length : undefined));
  if (people) return people.names.length !== 1;
  return !!scope && members !== 1;
}

/**
 * What a bot's conversation says under the message box: who reads it, where others could, and the worker, for a
 * coordinator on another computer, which has no checkout to name it. Null when there is nothing to say.
 */
export function useBotAudience(bot: ProjectBot | undefined, projectId: string | undefined): Audience | null {
  const teammates = useHasTeammates(projectId);
  if (!bot) return null;
  const worker = getActiveDaemon();
  const place = bot.coordinator && worker.kind !== 'local' ? worker.label : undefined;
  const readers = bot.shared ? 'Shared with the project' : teammates ? 'Private to you' : undefined;
  if (!readers) return place ? { Icon: Server, text: place } : null;
  return { Icon: bot.shared ? Users : Lock, text: [readers, place].filter(Boolean).join(' · ') };
}
