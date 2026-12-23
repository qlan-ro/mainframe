/** The open session's area while its worker is out of reach. The rest of the window doesn't need that worker. */
import type { ReactNode } from 'react';
import { ConnectionOverlay } from '@/app/ConnectionOverlay';
import { useConnectionLost } from '@/app/ConnectionStatusContext';
import { Button } from '@/components/ui/button';
import { useTranscriptCovered } from '@/features/chat/thread/transcript-cover';
import { LOCAL_WORKER } from '@/features/projects/placement/placement-store';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isWorkspace } from '@/lib/daemon/workspace';
import { mfToast } from '@/lib/toast';
import { DaemonUnreachableBody } from './DaemonUnreachableBody';
import { parseRemoteUrl } from './pair-daemon';
import { useSwitchToWorker } from './use-switch-to-worker';

/** An overview page has nothing to hide: only its message box needs the worker. */
function OfflineStrip({ label, onSwitchLocal }: { label: string; onSwitchLocal: () => void }) {
  return (
    <div
      role="status"
      className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 pb-3 text-sm"
    >
      <span className="text-muted-foreground">Can’t reach {label}. New messages won’t send until it’s back.</span>
      <Button variant="ghost" size="sm" data-testid="daemon-unreachable-switchlocal" onClick={onSwitchLocal}>
        Switch to This Mac
      </Button>
    </div>
  );
}

export function OfflineWorker({ children }: { children: ReactNode }) {
  const lost = useConnectionLost();
  const onPage = useTranscriptCovered();
  const switchToWorker = useSwitchToWorker();
  const { id, kind, label, baseUrl } = getActiveDaemon();
  // A lost local daemon is App's reconnect overlay.
  const offline = lost && kind === 'remote';
  const host = isWorkspace(id) ? undefined : parseRemoteUrl(baseUrl).host;
  const switchLocal = () =>
    void switchToWorker(LOCAL_WORKER, undefined, { carry: 'written' }).catch((error: unknown) =>
      mfToast.error('Couldn’t switch to This Mac', { description: error instanceof Error ? error.message : undefined }),
    );
  return (
    <div className="relative isolate flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col *:min-h-0 *:flex-1" inert={offline && !onPage}>
        {children}
      </div>
      {offline && onPage && <OfflineStrip label={label} onSwitchLocal={switchLocal} />}
      <ConnectionOverlay embedded open={offline && !onPage}>
        <DaemonUnreachableBody target={{ label, host }} onSwitchLocal={switchLocal} />
      </ConnectionOverlay>
    </div>
  );
}
