import { useState } from 'react';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { boundProject, useSharedWork } from '../cloud/workspace';
import { useActiveWorkerId } from '../projects/placement/worker-client';
import type { MoveDestination } from './destinations';
import { DeviceStep } from './DeviceStep';
import { sourceOfflineText, useSourceOnline } from './IncomingOffers';
import { isOpenOffer, memberName, useOffersStore } from './offers';
import { ProblemAlert } from './ProblemAlert';
import { GitChanges, SecretWarning } from './TravelReview';
import { useDestinationOptions, useOwnWorkers } from './use-destinations';
import { useTakeOver, type Arrived } from './use-take-over';
import { Field, WorkerFields, workerChoice, type Picked } from './WorkerFields';

type TakeOver = ReturnType<typeof useTakeOver>;

/** The offer as Cloud last listed it, and what the dialog needs to know around it. */
function useOfferFacts(opened: CloudHandoffOffer) {
  const work = useSharedWork();
  const entry = useOffersStore((s) => (s.account === work?.account ? s.projects[opened.projectId] : undefined));
  const project = work?.snapshot?.projects.find((p) => p.id === opened.projectId);
  return {
    account: work?.account,
    offer: entry?.offers.find((o) => o.id === opened.id) ?? opened,
    from: memberName(entry?.members, opened.ownerId),
    name: project?.name ?? 'the project',
    localId: (work && project && boundProject(work.account, project)) ?? undefined,
  };
}

function endedText(offer: CloudHandoffOffer, from: string): string {
  if (offer.status === 'withdrawn') return `${from} took this chat back.`;
  if (offer.status === 'expired') return 'This hand-off expired. Ask for a new one.';
  return 'This hand-off is finished.';
}

interface ChooseProps {
  facts: ReturnType<typeof useOfferFacts>;
  takeOver: TakeOver;
  close: () => void;
}

function WorkerSelect(props: {
  workers: MoveDestination[];
  value?: string;
  disabled: boolean;
  onChange: (worker: MoveDestination) => void;
}) {
  const pick = (id: string) => {
    const next = props.workers.find((worker) => worker.id === id);
    if (next) props.onChange(next);
  };
  return (
    <Field id="take-over-worker" label="Run on">
      <Select value={props.value ?? ''} disabled={props.disabled} onValueChange={pick}>
        <SelectTrigger id="take-over-worker" data-testid="take-over-worker" className="w-full min-w-0">
          <SelectValue placeholder="Choose one of your workers" />
        </SelectTrigger>
        <SelectContent>
          {props.workers.map((worker) => (
            <SelectItem key={worker.id} value={worker.id} data-testid={`take-over-worker-${worker.id}`}>
              <span className="truncate">{worker.label}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

function useLanding({ offer, name, localId, account }: ChooseProps['facts'], { client, dest }: TakeOver) {
  const active = useActiveWorkerId();
  const { options, failed } = useDestinationOptions(client, localId);
  const [picked, setPicked] = useState<Picked>({});
  const { project, adapter, choice } = workerChoice(options, picked, {
    name,
    project: dest?.id === active ? localId : undefined,
    adapter: options?.adapters[0]?.id,
  });
  const fields = { name, options, project, adapter, onPick: (next: Picked) => setPicked({ ...picked, ...next }) };
  return { fields, failed, choice, reset: () => setPicked({}), offline: useSourceOnline(account, offer) === false };
}

function Choose({ facts, takeOver, close }: ChooseProps) {
  const { dest, busy } = takeOver;
  const workers = useOwnWorkers(facts.localId);
  const { fields, failed, choice, reset, offline } = useLanding(facts, takeOver);
  return (
    <>
      <div className="flex min-w-0 flex-col gap-4">
        {offline && (
          <p role="status" className="text-sm text-muted-foreground" data-testid="take-over-offline">
            {sourceOfflineText(facts.from)}
          </p>
        )}
        <WorkerSelect
          workers={workers}
          value={dest?.id}
          disabled={busy}
          onChange={(next) => {
            reset();
            void takeOver.connect(next);
          }}
        />
        {failed && (
          <p role="alert" className="text-sm text-fail">
            {failed}
          </p>
        )}
        {dest && <WorkerFields worker={dest.label} {...fields} disabled={busy} />}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={close} data-testid="take-over-cancel">
          Cancel
        </Button>
        <Button
          disabled={!choice || busy || offline}
          onClick={() => choice && void takeOver.copy(choice)}
          data-testid="take-over-accept"
        >
          {busy ? 'Copying…' : 'Accept and copy'}
        </Button>
      </DialogFooter>
    </>
  );
}

function ReviewArrived({
  arrived,
  from,
  takeOver,
  close,
}: { arrived: Arrived; from: string } & Omit<ChooseProps, 'facts'>) {
  const { git, path } = arrived.checkout;
  const clean = !git.staged.total && !git.unstaged.total;
  return (
    <>
      <div className="flex min-h-0 min-w-0 flex-col gap-3 overflow-auto scroll-fade-y" data-testid="take-over-review">
        <p className="text-sm">
          {from}’s files are in a fresh worktree. Look through them first: your agent will work with them on your
          worker.
        </p>
        <p className="font-mono text-xs text-muted-foreground">{path}</p>
        <SecretWarning git={git} arrived />
        <GitChanges git={git} />
        {clean && <p className="text-xs text-muted-foreground">No uncommitted changes came along.</p>}
        <p className="text-xs text-muted-foreground">Your agent starts when you send a message.</p>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={close} disabled={takeOver.busy} data-testid="take-over-later">
          Not now
        </Button>
        <Button disabled={takeOver.busy} onClick={() => void takeOver.finish(arrived)} data-testid="take-over-finish">
          {takeOver.busy ? 'Opening…' : 'Take over'}
        </Button>
      </DialogFooter>
    </>
  );
}

export function TakeOverDialog({ offer: opened, close }: { offer: CloudHandoffOffer; close: () => void }) {
  const facts = useOfferFacts(opened);
  const { offer, from } = facts;
  const takeOver = useTakeOver(offer, facts.account, close);
  const { arrived, device } = takeOver;
  const ended = !isOpenOffer(offer) && !(arrived && offer.status === 'completed');
  return (
    <Dialog open onOpenChange={(open) => !open && !takeOver.busy && close()}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-4 wrap-anywhere" data-testid="take-over-dialog">
        <DialogHeader>
          <DialogTitle className="pr-6">Take over “{offer.title}”</DialogTitle>
          <DialogDescription>
            {ended
              ? endedText(offer, from)
              : `${from} handed you this chat. You get the conversation and its Git changes, and continue with your own account.`}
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
        {!ended && !arrived && !device && <Choose facts={facts} takeOver={takeOver} close={close} />}
        {arrived && !ended && <ReviewArrived arrived={arrived} from={from} takeOver={takeOver} close={close} />}
      </DialogContent>
    </Dialog>
  );
}
