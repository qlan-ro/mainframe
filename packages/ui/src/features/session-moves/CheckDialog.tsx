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
import { useCheck } from './use-check';

function useEnded({ offer }: CheckRequest['sent']) {
  const now = useOffersStore((s) => s.projects[offer.projectId]?.offers.find(({ id }) => id === offer.id));
  return isEndedOffer(now ?? offer);
}

function NothingToShow({ busy, retry, close }: { busy: boolean; retry?: () => void; close: () => void }) {
  return (
    <>
      {busy && (
        <p role="status" className="text-sm text-muted-foreground">
          Reading the chat…
        </p>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={close} data-testid="hand-off-check-close">
          Close
        </Button>
        {retry && (
          <Button disabled={busy} onClick={retry} data-testid="hand-off-check-again">
            Try again
          </Button>
        )}
      </DialogFooter>
    </>
  );
}

export function CheckDialog({ request, close }: { request: CheckRequest; close: () => void }) {
  const { offer, to } = request.sent;
  const { checked, error, busy, look, confirm } = useCheck(request, close);
  const ended = useEnded(request.sent);
  const shown = !ended && checked;
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-4 wrap-anywhere" data-testid="hand-off-check-dialog">
        <DialogHeader>
          <DialogTitle className="pr-6">Check “{offer.title}”</DialogTitle>
          <DialogDescription>
            {ended
              ? 'This offer is over. The chat is still yours.'
              : `${to} accepted this chat. Look at what is new before it goes. From then on it takes no messages here.`}
          </DialogDescription>
        </DialogHeader>
        {!ended && <ProblemAlert problem={error} />}
        {shown && (
          <HandOffReview
            to={{ kind: 'member', name: to }}
            review={checked.review}
            rows={checked.rows}
            unseen={checked.review.unseen}
            busy={busy}
            confirm={() => void confirm(checked)}
            cancel={close}
          />
        )}
        {!shown && <NothingToShow busy={busy} retry={error && !ended ? () => void look() : undefined} close={close} />}
      </DialogContent>
    </Dialog>
  );
}
