/** Shows the sender what came up in an accepted chat since they offered it. It goes once they confirm. */
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { CheckRequest } from './hand-off-request';
import { HandOffReview } from './HandOffReview';
import { isEndedOffer, useOffersStore } from './offers';
import { ProblemAlert } from './ProblemAlert';
import { StateRow } from '@/features/shared/StateRow';
import { useCheck } from './use-check';

function useEnded({ offer }: CheckRequest['sent']) {
  const now = useOffersStore((s) => s.projects[offer.projectId]?.offers.find(({ id }) => id === offer.id));
  return isEndedOffer(now ?? offer);
}

function NothingToShow({
  busy,
  look,
  failed,
  close,
}: {
  busy: boolean;
  look: () => void;
  failed: boolean;
  close: () => void;
}) {
  return (
    <>
      {busy && (
        <StateRow state="loading" message="Reading the session…" onRetry={look} testId="hand-off-check-reading-retry" />
      )}
      <DialogFooter>
        <Button variant="outline" onClick={close} data-testid="hand-off-check-close">
          Close
        </Button>
        {failed && (
          <Button busy={busy} onClick={look} data-testid="hand-off-check-again">
            Try again
          </Button>
        )}
      </DialogFooter>
    </>
  );
}

export function CheckDialog({ request, close }: { request: CheckRequest; close: () => void }) {
  const { offer, to } = request.sent;
  const { checked, error, failed, busy, look, confirm } = useCheck(request, close);
  const ended = useEnded(request.sent);
  const shown = !ended && checked;
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[85vh] flex-col gap-4 wrap-anywhere"
        data-testid="hand-off-check-dialog"
      >
        <DialogHeader>
          <DialogTitle fade>Check “{offer.title}”</DialogTitle>
          <DialogDescription>
            {ended
              ? 'This offer is over. The session is still yours.'
              : `${to} accepted this session. Look at what is new before it goes. From then on it takes no messages here.`}
          </DialogDescription>
        </DialogHeader>
        {!ended && <ProblemAlert problem={error} />}
        {shown && (
          <HandOffReview
            chatId={request.chatId}
            to={to}
            review={checked.review}
            rows={checked.rows}
            unseen={checked.review.unseen}
            busy={busy}
            failed={failed}
            confirm={() => void confirm(checked)}
            cancel={close}
          />
        )}
        {!shown && (
          <NothingToShow busy={busy && !ended} look={() => void look()} failed={!!error && !ended} close={close} />
        )}
      </DialogContent>
    </Dialog>
  );
}
