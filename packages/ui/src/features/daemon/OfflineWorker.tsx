/** The open session's area while its worker is out of reach. The rest of the window doesn't need that worker. */
import { useSyncExternalStore, type ReactNode } from 'react';
import { CloudOff, WifiOff } from 'lucide-react';

import { useReconnectPhase } from '@/app/ConnectionStatusContext';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { Spinner } from '@/components/ui/spinner';
import { TOP_STRIP } from '@/features/chat/composer/strips/strip-chrome';
import { LOCAL_WORKER } from '@/features/projects/placement/placement-store';
import { getActiveDaemon, subscribeActiveDaemon } from '@/lib/daemon/active-daemon';
import { useHasInternet } from '@/lib/internet';
import { mfToast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { useWorkerSessions } from '../sessions/runtime/worker-sessions';
import { silentSince } from './offline-text';
import { useSwitchToWorker } from './use-switch-to-worker';

function Strip({ icon, text, children }: { icon: ReactNode; text: string; children?: ReactNode }) {
  return (
    <div role="status" className={cn(TOP_STRIP, 'gap-2 px-2.5 text-meta text-muted-foreground')}>
      <span className="flex min-h-7 min-w-0 flex-1 items-center gap-2 [&>svg]:size-3.5 [&>svg]:shrink-0">
        {icon}
        <FadeLabel>{text}</FadeLabel>
      </span>
      {children}
    </div>
  );
}

export function OfflineWorker() {
  const lost = useReconnectPhase();

  const switchToWorker = useSwitchToWorker();
  const online = useHasInternet();
  const { id, kind, label } = useSyncExternalStore(subscribeActiveDaemon, getActiveDaemon);
  const answeredAt = useWorkerSessions((s) => s.workers[id]?.answeredAt);
  const switchLocal = () =>
    void switchToWorker(LOCAL_WORKER, undefined, { carry: 'written' }).catch((error: unknown) =>
      mfToast.error('Couldn’t switch to this Mac', { description: error instanceof Error ? error.message : undefined }),
    );
  if (lost !== 'offline') return null;
  if (kind !== 'remote')
    return <Strip icon={<Spinner aria-hidden />} text="Reconnecting… You can send when it’s back." />;
  return (
    <Strip
      icon={online ? <CloudOff aria-hidden /> : <WifiOff aria-hidden />}
      text={`${online ? silentSince(label, answeredAt) : 'This Mac has no internet'}. Sending is off.`}
    >
      <Button
        variant="ghost"
        size="xs"
        className="text-accent-ink hover:text-accent-ink"
        data-testid="daemon-unreachable-switchlocal"
        onClick={switchLocal}
      >
        Switch to this Mac
      </Button>
    </Strip>
  );
}
