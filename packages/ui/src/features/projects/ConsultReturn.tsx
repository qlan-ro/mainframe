import { useMemo } from 'react';
import { CornerUpLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { mfToast } from '@/lib/toast';
import { useSwitchToWorker } from './bot-directory';
import { askingHome, useConsultLinks } from './placement/consult-links';
import { openOn } from './placement/remote-consult';
import { useActiveWorkerId, workerLabel } from './placement/worker-client';

/** In a consult a Home on another worker asked for: the way back to that Home. */
export function ConsultReturn({ conversation }: { conversation: string }) {
  const workerId = useActiveWorkerId();
  const byHome = useConsultLinks((s) => s.byHome);
  const home = useMemo(() => askingHome(byHome, workerId, conversation), [byHome, workerId, conversation]);
  const switchToWorker = useSwitchToWorker();
  if (!home) return null;
  const back = () =>
    openOn(home.workerId, home.projectId, home.chatId, switchToWorker).catch((error: unknown) =>
      mfToast.error('Couldn’t return to Home', { description: error instanceof Error ? error.message : undefined }),
    );
  return (
    <div className="flex items-center gap-2 border-b border-border px-4 py-1.5 text-meta text-muted-foreground">
      <span className="min-w-0 truncate">Private consult asked from Home on {workerLabel(home.workerId)}</span>
      <Button data-testid="consult-return" variant="link" size="xs" className="h-auto p-0" onClick={() => void back()}>
        <CornerUpLeft />
        Back to Home
      </Button>
    </div>
  );
}
