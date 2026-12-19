import { useEffect, useState } from 'react';
import { ArrowRightLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ContextMenuItem } from '@/components/ui/context-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useMoveStatus } from './status';
import { MoveChoose } from './MoveChoose';
import { MoveReview } from './MoveReview';
import { useMoveDialog, type MoveStep } from './use-move-dialog';

export type MoveRequest = { chatId: string; localId: string; title?: string; adapterId?: string };
const events = new EventTarget();

export function MoveSessionItem(request: MoveRequest) {
  return (
    <ContextMenuItem
      data-testid="sessions-ctx-move"
      onSelect={() => events.dispatchEvent(new CustomEvent('move', { detail: request }))}
    >
      <ArrowRightLeft />
      Continue on another worker…
    </ContextMenuItem>
  );
}

function Done({ step, ...actions }: { step: MoveStep & { kind: 'done' } } & ReturnType<typeof useMoveDialog>) {
  const { outcome } = step;
  const confirmed = useMoveStatus(step.plan.chatId);
  const committed = outcome.kind === 'committed' || confirmed?.moveId === outcome.link.moveId;
  return (
    <>
      <p className="text-sm" data-testid="session-move-done">
        {committed
          ? 'The session moved. The continuation didn’t open yet. You can open it from the original at any time.'
          : 'We lost the connection during the move. Check the original worker before continuing.'}
      </p>
      <DialogFooter>
        <Button variant="outline" onClick={actions.cancel} data-testid="session-move-close">
          Close
        </Button>
        <Button
          onClick={() => void (committed ? actions.open(outcome.link) : actions.recheck(outcome.link))}
          data-testid="session-move-retry"
        >
          {committed ? 'Open continuation' : 'Check again'}
        </Button>
      </DialogFooter>
    </>
  );
}

function MoveDialog({ request, close }: { request: MoveRequest; close: () => void }) {
  const dialog = useMoveDialog(request.chatId, request.localId, close, request.title);
  const { step, error, client } = dialog;
  const label = client?.label ?? 'another worker';
  return (
    <Dialog open onOpenChange={(open) => !open && dialog.cancel()}>
      <DialogContent className="flex max-h-[85vh] flex-col wrap-anywhere" data-testid="session-move-dialog">
        <DialogHeader>
          <DialogTitle>Continue on another worker</DialogTitle>
          <DialogDescription>
            Move this conversation and its current Git changes once. The original stays here, read-only.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-sm text-fail" data-testid="session-move-error">
            {error}
          </p>
        )}
        {step.kind === 'choose' && (
          <MoveChoose
            localId={request.localId}
            sourceAdapterId={request.adapterId}
            client={client}
            connect={dialog.connect}
            review={dialog.review}
            cancel={dialog.cancel}
          />
        )}
        {(step.kind === 'review' || step.kind === 'moving') && (
          <MoveReview
            plan={step.plan}
            label={label}
            phase={step.kind === 'moving' ? step.phase : undefined}
            confirm={() => void dialog.confirm(step.plan)}
            cancel={dialog.cancel}
          />
        )}
        {step.kind === 'done' && <Done {...dialog} step={step} />}
      </DialogContent>
    </Dialog>
  );
}

export function MoveHost() {
  const [request, setRequest] = useState<MoveRequest>();
  useEffect(() => {
    const open = (e: Event) => e instanceof CustomEvent && setRequest(e.detail as MoveRequest);
    events.addEventListener('move', open);
    return () => events.removeEventListener('move', open);
  }, []);
  if (!request) return null;
  return <MoveDialog key={request.chatId} request={request} close={() => setRequest(undefined)} />;
}
