import { workerInSentence } from '@/lib/daemon/local-target';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectTrigger, SelectValue } from '@/components/ui/select';
import { boundProject } from '../cloud/workspace';
import { repositoryFolder } from './clone-project';
import type { MoveDestination } from './destinations';
import { DeclineOffer } from './DeclineOffer';
import type { OfferFacts } from './TakeOverDialog';
import { takeOverPlaces } from './take-over-places';
import { useDestinationOptions, useOnlyWorker, useOwnWorkers } from './use-destinations';
import { holdUpText } from './accepted-offers';
import { useSourceState, type SourceState } from './use-source-state';
import type { TakeOverStep, useTakeOver } from './use-take-over';
import { Field, WorkerFailed, WorkerFields, workerChoice, type Picked } from './WorkerFields';
import { WorkerOption } from './WorkerOption';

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
            <WorkerOption key={worker.id} worker={worker} value={worker.id} testId={`take-over-worker-${worker.id}`} />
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
  const { choice, missing, ...shown } = workerChoice(options, picked, {
    name,
    folder: repositoryFolder(name),
    project: (account && dest && boundProject(account, shared, dest.id)) ?? undefined,
    adapter: options?.adapters[0]?.id,
  });
  const fields = { name, options, ...shown, onPick: (next: Picked) => setPicked({ ...picked, ...next }) };
  return { fields, failed: lost ?? failed, choice, missing, reset: () => setPicked({}) };
}

/** Starts on the worker an earlier try used, where the chat may be waiting already, or on the only one there is. */
function useFirstWorker({ offer, localId }: OfferFacts, workers: MoveDestination[], { dest, connect }: TakeOver) {
  const only = useOnlyWorker(localId);
  const first = workers.find(({ id }) => id === takeOverPlaces.of(offer.id)) ?? only;
  const firstId = first?.id;
  useEffect(() => {
    if (first && !dest) void connect(first);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only once that worker is listed
  }, [firstId]);
}

const connectingText = (from: string) => `Connecting to ${from}’s worker…`;

/** Before anything is asked of the sender's worker. */
function sourceText(from: string, source: SourceState | undefined): string | undefined {
  if (source?.presence === 'connecting') return connectingText(from);
  if (source?.presence === 'offline')
    return `It’s on ${from}’s worker, which is offline. You can take it over when it’s back.`;
  return undefined;
}

/** What the sender has to settle first. Nothing once the chat arrived here. */
function heldUp(source: SourceState | undefined, from: string): string | undefined {
  if (source?.presence !== 'online' || source.state === 'waiting' || source.state === 'ready') return undefined;
  return holdUpText(source.state, from);
}

function waitingText(from: string, source: SourceState | undefined, held: string | undefined): string {
  if (held) return `${held} Leave this open, or close it and come back later.`;
  if (source?.presence === 'offline')
    return `Waiting for ${from}’s worker, which is offline. Leave this open, or close it and come back later.`;
  return source?.presence === 'online' ? `Waiting for ${from}’s worker to send the session…` : connectingText(from);
}

function progressText(
  step: TakeOverStep,
  from: string,
  worker: string,
  source?: SourceState,
  held?: string,
): string | undefined {
  if (step === 'waiting') return waitingText(from, source, held);
  if (step === 'receiving') return `Copying the session and its files to ${workerInSentence(worker)}…`;
  if (step === 'preparing') return `Preparing the files on ${workerInSentence(worker)}…`;
  return undefined;
}

const Status = ({ testId, children }: { testId: string; children: string }) => (
  <p role="status" className="text-sm text-muted-foreground" data-testid={testId}>
    {children}
  </p>
);

export function TakeOverChoose({ facts, takeOver, close }: TakeOverChooseProps) {
  const { offer, from, account, localId } = facts;
  const { dest, step, here } = takeOver;
  const workers = useOwnWorkers(localId);
  const { fields, failed, choice, missing, reset } = useLanding(facts, takeOver);
  const source = useSourceState(account, offer, step === 'waiting');
  const offline = source?.presence === 'offline' && !here;
  const held = here || offer.status !== 'accepted' ? undefined : heldUp(source, from);
  useFirstWorker(facts, workers, takeOver);
  const progress = step && progressText(step, from, dest?.label ?? 'your worker', source, held);
  const status = progress ?? (step || here ? undefined : (sourceText(from, source) ?? held));
  return (
    <>
      <div className="flex min-h-0 min-w-0 flex-col gap-4 overflow-auto scroll-fade-y">
        {status && <Status testId={`take-over-${step ?? 'offline'}`}>{status}</Status>}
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
          busy={!!step}
          disabled={!choice || offline}
          disabledReason={offline || failed ? undefined : dest ? missing : 'Choose a worker first'}
          onClick={() => choice && void takeOver.copy(choice)}
          data-testid="take-over-accept"
        >
          {takeOver.refused && !step ? 'Try again' : offer.status === 'accepted' ? 'Continue' : 'Accept and copy'}
        </Button>
      </DialogFooter>
    </>
  );
}
