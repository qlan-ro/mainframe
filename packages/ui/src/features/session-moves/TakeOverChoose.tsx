import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { boundProject } from '../cloud/workspace';
import { repositoryFolder } from './clone-project';
import type { MoveDestination } from './destinations';
import { DeclineOffer } from './DeclineOffer';
import type { OfferFacts } from './TakeOverDialog';
import { takeOverPlaces } from './take-over-places';
import { useDestinationOptions, useOwnWorkers } from './use-destinations';
import { holdUpText } from './accepted-offers';
import { sourceOfflineText, useSourceState, type SourceState } from './use-source-state';
import type { TakeOverStep, useTakeOver } from './use-take-over';
import { Field, WorkerFailed, WorkerFields, workerChoice, type Picked } from './WorkerFields';

type TakeOver = ReturnType<typeof useTakeOver>;

interface TakeOverChooseProps {
  facts: OfferFacts;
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

function useLanding({ name, localId, account, offer }: OfferFacts, { client, dest, failed: lost }: TakeOver) {
  const shared = { id: offer.projectId, membershipId: offer.recipientId };
  const { options, failed } = useDestinationOptions(client, localId);
  const [picked, setPicked] = useState<Picked>({});
  const { choice, ...shown } = workerChoice(options, picked, {
    name,
    folder: repositoryFolder(name),
    project: (account && dest && boundProject(account, shared, dest.id)) ?? undefined,
    adapter: options?.adapters[0]?.id,
  });
  const fields = { name, options, ...shown, onPick: (next: Picked) => setPicked({ ...picked, ...next }) };
  return { fields, failed: lost ?? failed, choice, reset: () => setPicked({}) };
}

/** Returns to the worker an earlier try used, where the chat may be waiting already. */
function useEarlierPlace(offerId: string, workers: MoveDestination[], { dest, connect }: TakeOver) {
  const earlier = workers.find(({ id }) => id === takeOverPlaces.of(offerId));
  const earlierId = earlier?.id;
  useEffect(() => {
    if (earlier && !dest) void connect(earlier);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only once that worker is listed
  }, [earlierId]);
}

/** What the sender has to settle first. Nothing once the chat arrived here. */
function heldUp(source: SourceState | undefined, from: string): string | undefined {
  if (!source?.online || source.state === 'waiting' || source.state === 'ready') return undefined;
  return holdUpText(source.state, from);
}

function progressText(
  step: TakeOverStep,
  from: string,
  worker: string,
  { offline, held }: { offline: boolean; held?: string },
): string | undefined {
  if (step === 'waiting') {
    if (held) return `${held} Leave this open, or close it and come back later.`;
    return offline
      ? `Waiting for ${from}’s worker, which is offline. Leave this open, or close it and come back later.`
      : `Waiting for ${from}’s worker to send the chat…`;
  }
  if (step === 'receiving') return `Copying the conversation and files to ${worker}…`;
  if (step === 'preparing') return `Preparing the files on ${worker}…`;
  return undefined;
}

const BUTTON: Partial<Record<TakeOverStep, string>> = { checking: 'Checking…', waiting: 'Waiting…' };

export function TakeOverChoose({ facts, takeOver, close }: TakeOverChooseProps) {
  const { offer, from, account, localId } = facts;
  const { dest, step, here } = takeOver;
  const workers = useOwnWorkers(localId);
  const { fields, failed, choice, reset } = useLanding(facts, takeOver);
  const source = useSourceState(account, offer, step === 'waiting');
  const offline = source?.online === false && !here;
  const held = here || offer.status !== 'accepted' ? undefined : heldUp(source, from);
  useEarlierPlace(offer.id, workers, takeOver);
  const progress = step && progressText(step, from, dest?.label ?? 'your worker', { offline, held });
  const status = progress ?? (step ? undefined : offline ? sourceOfflineText(from) : held);
  return (
    <>
      <div className="flex min-h-0 min-w-0 flex-col gap-4 overflow-auto scroll-fade-y">
        {status && (
          <p role="status" className="text-sm text-muted-foreground" data-testid={`take-over-${step ?? 'offline'}`}>
            {status}
          </p>
        )}
        <WorkerSelect
          workers={workers}
          value={dest?.id}
          disabled={!!step}
          onChange={(next) => {
            reset();
            void takeOver.connect(next);
          }}
        />
        {dest && failed && <WorkerFailed text={failed} retry={() => void takeOver.connect(dest)} />}
        {dest && !failed && (
          <WorkerFields worker={dest.label} {...fields} cloning={takeOver.cloning} disabled={!!step} />
        )}
      </div>
      <DialogFooter>
        {account && (!step || step === 'waiting') && <DeclineOffer offer={offer} account={account} close={close} />}
        <Button variant="outline" onClick={close} data-testid="take-over-cancel">
          {step ? 'Close' : 'Cancel'}
        </Button>
        <Button
          disabled={!choice || !!step || offline}
          onClick={() => choice && void takeOver.copy(choice)}
          data-testid="take-over-accept"
        >
          {step ? (BUTTON[step] ?? 'Copying…') : offer.status === 'accepted' ? 'Continue' : 'Accept and copy'}
        </Button>
      </DialogFooter>
    </>
  );
}
