/** The open session's area while its worker is out of reach. The rest of the window doesn't need that worker. */
import { useSyncExternalStore } from 'react';

import { useReconnectPhase } from '@/app/ConnectionStatusContext';
import { Button } from '@/components/ui/button';
import { LOCAL_WORKER } from '@/features/projects/placement/placement-store';
import { getActiveDaemon, subscribeActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { useSwitchToWorker } from './use-switch-to-worker';

function OfflineStrip({ label, onSwitchLocal }: { label: string; onSwitchLocal: () => void }) {
  return (
    <div
      role="status"
      className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 pb-3 text-sm"
    >
      <span className="text-muted-foreground">{label} is offline. New messages won’t send until it’s back.</span>
      <Button variant="ghost" size="sm" data-testid="daemon-unreachable-switchlocal" onClick={onSwitchLocal}>
        Switch to this Mac
      </Button>
    </div>
  );
}

export function OfflineWorker() {
  const lost = useReconnectPhase();

  const switchToWorker = useSwitchToWorker();
  const { kind, label } = useSyncExternalStore(subscribeActiveDaemon, getActiveDaemon);
  const switchLocal = () =>
    void switchToWorker(LOCAL_WORKER, undefined, { carry: 'written' }).catch((error: unknown) =>
      mfToast.error('Couldn’t switch to this Mac', { description: error instanceof Error ? error.message : undefined }),
    );
  if (lost !== 'offline') return null;
  if (kind === 'remote') return <OfflineStrip label={label} onSwitchLocal={switchLocal} />;
  return (
    <p role="status" className="px-3 py-1 text-meta text-muted-foreground">
      This Mac is offline. Reconnecting… You can send when it’s back.
    </p>
  );
}
