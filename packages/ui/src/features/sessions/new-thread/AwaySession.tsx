import { useEffect } from 'react';
import { CloudOffIcon, WifiOffIcon } from 'lucide-react';
import { useHasInternet } from '@/lib/internet';
import { GuestHeader } from '../../chat/thread/GuestHeader';
import { GuestNotice, type Notice } from '../../chat/thread/GuestNotice';
import { useWorkerLabel } from '../../projects/placement/use-worker-label';
import type { SessionRef } from '../navigation-turn';
import { botOfChat, useWorkerSessions, workingOn, type WorkerEntry } from '../runtime/worker-sessions';
import { agents, silentSince } from '../../daemon/offline-text';
import { useOpenWorkerSession } from '../sidebar/use-open-worker-session';

/** Whose trouble it is, and what was going on there. */
function awayNotice(worker: string, entry: WorkerEntry | undefined, online: boolean): Notice {
  const working = workingOn(entry);
  if (!online)
    return {
      icon: <WifiOffIcon />,
      title: 'This Mac has no internet',
      text: working
        ? `${agents(working)} working on ${worker}, and can go on without you. This opens when you are back online.`
        : `This session is on ${worker}. It opens when you are back online.`,
    };
  const then = working ? `${agents(working)} working then. ` : '';
  return {
    icon: <CloudOffIcon />,
    title: silentSince(worker, entry?.answeredAt),
    text: `${then}It may be asleep, switched off or without internet.`,
  };
}

/** Stands in for a session whose worker is offline, and opens it once that worker answers again. */
export function AwaySession({ away }: { away: SessionRef }) {
  const { workerId, projectId, chatId } = away;
  const entry = useWorkerSessions((s) => s.workers[workerId]);
  const open = useOpenWorkerSession();
  useEffect(
    () =>
      useWorkerSessions.subscribe(({ workers }, before) => {
        if (workers[workerId]?.online && !before.workers[workerId]?.online) open(away);
      }),
    [away, open, workerId],
  );
  const worker = useWorkerLabel(workerId);
  const online = useHasInternet();
  const bot = botOfChat(entry, chatId);
  const title = bot?.name ?? entry?.items.find(({ id }) => id === chatId)?.title;
  return (
    <div className="flex flex-col">
      <GuestHeader
        kind="session"
        name={title || 'Untitled session'}
        face={bot?.face}
        projectId={projectId}
        projectName={entry?.projects.find(({ id }) => id === projectId)?.name}
      />
      <GuestNotice testId="away-session" {...awayNotice(worker, entry, online)} />
    </div>
  );
}
