import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { DeclineOffer } from './DeclineOffer';
import type { OfferFacts } from './TakeOverDialog';
import { Section } from './ListSection';
import { ArrivedSecrets } from './SecretFiles';
import { Commits, GitChanges } from './TravelReview';
import type { Arrived } from './use-take-over';

interface TakeOverReviewProps {
  arrived: Arrived;
  facts: OfferFacts;
  /** The chat is this person's already and only has to be opened. */
  taken: boolean;
  busy: boolean;
  failed: boolean;
  finish: () => void;
  close: () => void;
}

/** The files as they are on the recipient's worker, before an agent can touch them. */
export function TakeOverReview({ arrived, facts, taken, busy, failed, finish, close }: TakeOverReviewProps) {
  const { offer, account, from } = facts;
  const { git, path, leftOut = [] } = arrived.checkout;
  const clean = !git.staged.total && !git.unstaged.total;
  return (
    <>
      <div
        role="region"
        aria-label="Files"
        tabIndex={0}
        className="-mx-2 flex min-h-0 min-w-0 flex-col gap-3 px-2 py-1 overflow-auto scroll-fade-y focus-visible:focus-line-inset"
        data-testid="take-over-review"
      >
        <p className="text-sm">
          {from}’s files are in a fresh worktree. Look through them first: your agent will work with them on your
          worker.
        </p>
        <p className="font-mono text-xs text-muted-foreground">{path}</p>
        <ArrivedSecrets git={git} />
        <Commits title="Commits" git={git} />
        <GitChanges git={git} />
        <Section
          title={`Kept back by ${from}`}
          list={{ total: leftOut.length, items: leftOut }}
          render={(file) => file}
        />
        {clean && <p className="text-xs text-muted-foreground">No uncommitted changes came along.</p>}
        <p className="text-xs text-muted-foreground">Your agent starts when you send a message.</p>
      </div>
      <DialogFooter>
        {account && !busy && <DeclineOffer offer={offer} account={account} close={close} />}
        <Button variant="outline" onClick={close} disabled={busy} data-testid="take-over-later">
          Not now
        </Button>
        <Button busy={busy} onClick={finish} data-testid="take-over-finish">
          {failed && !busy ? 'Try again' : taken ? 'Open session' : 'Take over'}
        </Button>
      </DialogFooter>
    </>
  );
}
