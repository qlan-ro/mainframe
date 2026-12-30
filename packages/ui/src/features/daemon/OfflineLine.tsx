import { CloudOff, WifiOff } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { FadeLabel } from '@/components/ui/fade-label';
import { useHasInternet } from '@/lib/internet';
import { LOCAL_WORKER } from '../projects/placement/placement-store';
import { useWorkerLabel } from '../projects/placement/use-worker-label';
import { useSessionWorkerIds } from '../sessions/runtime/use-worker-index';
import { useWorkerSessions } from '../sessions/runtime/worker-sessions';

function Away({ first, second, count }: { first: string; second?: string; count: number }) {
  const [one, other] = [useWorkerLabel(first), useWorkerLabel(second ?? first)];
  if (count > 2) return `${count} workers are offline`;
  return second ? `${one} and ${other} are offline` : `${one} is offline`;
}

/** At the bottom of the list, why some of its sessions are grey. */
export function OfflineLine() {
  const ids = useSessionWorkerIds();
  const online = useHasInternet();
  const away = useWorkerSessions(
    useShallow(({ workers }) =>
      ids.filter((id) => id !== LOCAL_WORKER && workers[id]?.online === false && !workers[id].unasked),
    ),
  );
  const [first, second] = away;
  if (!first) return null;
  const Icon = online ? CloudOff : WifiOff;
  return (
    <div
      role="status"
      data-testid="sidebar-offline"
      className="mx-2 flex h-9 shrink-0 items-center gap-2 border-t border-sidebar-border px-1.5 text-body text-sidebar-foreground"
    >
      <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <FadeLabel>{online ? <Away first={first} second={second} count={away.length} /> : 'No internet'}</FadeLabel>
    </div>
  );
}
