import { useEffect } from 'react';
import { WifiOffIcon } from 'lucide-react';
import { GuestHeader } from '../../chat/thread/GuestHeader';
import { GuestNotice } from '../../chat/thread/GuestNotice';
import { useWorkerLabel } from '../../projects/placement/use-worker-label';
import type { SessionRef } from '../navigation-turn';
import { useWorkerSessions } from '../runtime/worker-sessions';
import { useOpenWorkerSession } from '../sidebar/use-open-worker-session';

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
  const title = entry?.bots[chatId]?.name ?? entry?.items.find(({ id }) => id === chatId)?.title;
  return (
    <div className="flex flex-col">
      <GuestHeader
        kind="session"
        name={title || 'Untitled session'}
        projectId={projectId}
        projectName={entry?.projects.find(({ id }) => id === projectId)?.name}
      />
      <GuestNotice
        icon={<WifiOffIcon />}
        testId="away-session"
        title={`${worker} is offline`}
        text={`This session stays there and opens again when ${worker} is back.`}
      />
    </div>
  );
}
