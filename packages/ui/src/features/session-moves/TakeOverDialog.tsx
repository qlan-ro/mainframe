import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { boundProject, useSharedWork } from '../cloud/workspace';
import { DeviceStep } from './DeviceStep';
import { isOpenOffer, memberName, takenElsewhere, useOffersStore } from './offers';
import { ProblemAlert } from './ProblemAlert';
import { TakeOverChoose } from './TakeOverChoose';
import { TakeOverReview } from './TakeOverReview';
import { useTakeOver } from './use-take-over';

/** The offer as Cloud last listed it, and what the dialog needs to know around it. */
function useOfferFacts(opened: CloudHandoffOffer) {
  const work = useSharedWork();
  const entry = useOffersStore((s) => (s.account === work?.account ? s.projects[opened.projectId] : undefined));
  const project = work?.snapshot?.projects.find((p) => p.id === opened.projectId);
  return {
    account: work?.account,
    offer: entry?.offers.find((o) => o.id === opened.id) ?? opened,
    from: memberName(entry?.members, opened.ownerId),
    left: !!work?.snapshot && !project,
    name: project?.name ?? 'the project',
    localId: (work && project && boundProject(work.account, project)) ?? undefined,
  };
}

export type OfferFacts = ReturnType<typeof useOfferFacts>;

function endedText({ offer, from, left }: OfferFacts, elsewhere: boolean): string {
  if (elsewhere) return 'You took this session over on another of your workers. The copy here is removed.';
  if (offer.status === 'withdrawn' && left) return `You’re no longer in this project. The session stays with ${from}.`;
  if (offer.status === 'withdrawn') return `${from} withdrew this offer.`;
  if (offer.status === 'expired') return 'This hand-off expired. Ask for a new one.';
  return 'This hand-off is finished.';
}

export function TakeOverDialog({ offer: opened, close }: { offer: CloudHandoffOffer; close: () => void }) {
  const facts = useOfferFacts(opened);
  const { offer, from } = facts;
  const takeOver = useTakeOver(offer, facts.account, close);
  const { arrived, device } = takeOver;
  const elsewhere = !!arrived && takenElsewhere(offer, arrived.publicKey);
  const taken = !!arrived && offer.status === 'completed' && !elsewhere;
  const ended = !isOpenOffer(offer) && !taken;
  return (
    <Dialog open onOpenChange={(open) => !open && takeOver.step !== 'finishing' && close()}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[85vh] flex-col gap-4 wrap-anywhere"
        data-testid="take-over-dialog"
      >
        <DialogHeader>
          <DialogTitle fade>Take over “{offer.title}”</DialogTitle>
          <DialogDescription>
            {ended
              ? endedText(facts, elsewhere)
              : `${from} handed you this session. You get its messages and Git changes, and continue with your own account.`}
          </DialogDescription>
        </DialogHeader>
        {!ended && <ProblemAlert problem={takeOver.error} />}
        {ended && (
          <DialogFooter>
            <Button variant="outline" onClick={close} data-testid="take-over-close">
              Close
            </Button>
          </DialogFooter>
        )}
        {!ended && !arrived && device && <DeviceStep {...device} from={from} close={close} />}
        {!ended && !arrived && !device && <TakeOverChoose facts={facts} takeOver={takeOver} close={close} />}
        {arrived && !ended && (
          <TakeOverReview
            arrived={arrived}
            facts={facts}
            taken={taken}
            busy={takeOver.step === 'finishing'}
            failed={takeOver.refused}
            finish={() => void takeOver.finish(arrived)}
            close={close}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
