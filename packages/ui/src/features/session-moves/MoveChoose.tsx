import { useEffect, useState } from 'react';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { CloneProgress } from '@qlan-ro/mainframe-types';
import { useProjectsStore } from '@/store/projects';
import { FadeLabel } from '@/components/ui/fade-label';
import { repositoryFolder } from './clone-project';
import type { DestinationClient, MoveDestination } from './destinations';
import type { HandOffRequest } from './hand-off-request';
import { useDestinationOptions } from './use-destinations';
import {
  allTargets,
  suggestedTarget,
  targetId,
  targetLabel,
  useHandOffTargets,
  type Target,
  type Targets,
} from './use-hand-off-targets';
import type { MoveChoice } from './use-move-dialog';
import { Field, WorkerFailed, WorkerFields, workerChoice, type Picked } from './WorkerFields';
import { WorkerOption } from './WorkerOption';

interface MoveChooseProps {
  request: HandOffRequest;
  client?: DestinationClient;
  /** Why the chosen worker can't be used. */
  failed?: string;
  busy: boolean;
  cloning?: CloneProgress;
  connect: (dest: MoveDestination | undefined) => Promise<unknown>;
  reviewMove: (choice: MoveChoice) => Promise<void>;
  reviewPerson: (member: CloudMember) => Promise<void>;
  cancel: () => void;
}

function TargetGroup({ label, targets }: { label: string; targets: Target[] }) {
  if (!targets.length) return null;
  return (
    <SelectGroup>
      <SelectLabel>{label}</SelectLabel>
      {targets.map((target) => {
        const id = targetId(target);
        const testId = `hand-off-to-${id}`;
        return target.kind === 'worker' ? (
          <WorkerOption key={id} worker={target.worker} value={id} testId={testId} />
        ) : (
          <SelectItem key={id} value={id} data-testid={testId}>
            <FadeLabel>{targetLabel(target)}</FadeLabel>
          </SelectItem>
        );
      })}
    </SelectGroup>
  );
}

function TargetSelect(props: { targets: Targets; value?: string; disabled: boolean; onChange: (id: string) => void }) {
  const all = allTargets(props.targets);
  return (
    <Field id="hand-off-to" label="Hand off to">
      <Select value={props.value ?? ''} onValueChange={props.onChange} disabled={props.disabled || !all.length}>
        <SelectTrigger id="hand-off-to" data-testid="hand-off-to" className="w-full min-w-0">
          <SelectValue placeholder={all.length ? 'Choose a worker or a person' : 'No other worker or person yet'} />
        </SelectTrigger>
        <SelectContent>
          <TargetGroup label="Your workers" targets={all.filter((t) => t.kind === 'worker')} />
          <TargetGroup label="People in this project" targets={all.filter((t) => t.kind === 'member')} />
        </SelectContent>
      </Select>
    </Field>
  );
}

/** Starts on the agent's suggestion once it resolves; the owner's own choice stands from then on. */
function useTarget(request: HandOffRequest, targets: Targets, connect: MoveChooseProps['connect'], open?: string) {
  const [chosen, setChosen] = useState<string | undefined>(open && `worker:${open}`);
  const all = allTargets(targets);
  const suggested = request.suggestion?.target
    ? suggestedTarget(targets, request.suggestion.target)
    : targets.workers.length === 1
      ? all.find((t) => t.kind === 'worker')
      : undefined;
  const target = all.find((t) => targetId(t) === chosen) ?? (chosen ? undefined : suggested);
  const worker = target?.kind === 'worker' ? target.worker : undefined;
  const workerId = worker?.id;
  useEffect(() => {
    if (workerId !== open) void connect(worker);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only another worker reconnects
  }, [workerId]);
  return { target, choose: setChosen };
}

/** Who gets the chat, where it lands there, and whether that is enough to review it. */
function useChoice({ request, client, failed: lost, connect, reviewMove, reviewPerson }: MoveChooseProps) {
  const targets = useHandOffTargets(request.localId);
  const { target, choose } = useTarget(request, targets, connect, client?.id);
  const local = useProjectsStore((s) => s.projects.find((p) => p.id === request.localId));
  const name = local?.name ?? 'the project';
  const { options, failed } = useDestinationOptions(client, request.localId);
  const [picked, setPicked] = useState<Picked>({});
  const [working, setWorking] = useState(false);
  const defaults = { name, folder: repositoryFolder(name, local?.path), adapter: request.adapterId };
  const { choice, ...shown } = workerChoice(options, picked, defaults);
  const chosen = target?.kind === 'worker' && client?.id === target.worker.id ? choice : undefined;
  async function submit() {
    setWorking(true);
    if (target?.kind === 'member') await reviewPerson(target.member);
    else if (chosen) await reviewMove(chosen);
    setWorking(false);
  }
  function retarget(id: string) {
    setPicked({});
    choose(id);
  }
  const fields = { name, options, ...shown, onPick: (next: Picked) => setPicked({ ...picked, ...next }) };
  const ready = target?.kind === 'member' || !!chosen;
  return {
    targets,
    target,
    retarget,
    fields,
    failed: lost ?? failed,
    working,
    ready,
    submit,
    clones: !!chosen && 'clone' in chosen,
  };
}

export function MoveChoose(props: MoveChooseProps) {
  const { targets, target, retarget, fields, failed, working, ready, submit, clones } = useChoice(props);
  const busy = working || props.busy;
  const wanted = props.request.suggestion?.target?.name;
  return (
    <>
      <div className="flex min-h-0 min-w-0 flex-col gap-4 overflow-auto scroll-fade-y">
        <TargetSelect targets={targets} value={target && targetId(target)} disabled={busy} onChange={retarget} />
        {wanted && !target && targets.settled && (
          <p className="text-xs text-muted-foreground" data-testid="hand-off-unknown-target">
            The agent suggested {wanted}, which isn’t available. Choose where the chat goes.
          </p>
        )}
        {target?.kind === 'worker' && failed && (
          <WorkerFailed text={failed} retry={() => void props.connect(target.worker)} />
        )}
        {target?.kind === 'worker' && !failed && (
          <WorkerFields worker={target.worker.label} {...fields} cloning={props.cloning} disabled={busy} />
        )}
        {target?.kind === 'member' && (
          <p className="text-sm text-muted-foreground" data-testid="hand-off-person-note">
            {target.member.name} has to accept. They continue on their own worker and pay for it from then on.
          </p>
        )}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={props.cancel} data-testid="hand-off-cancel">
          Cancel
        </Button>
        <Button disabled={!ready || busy} onClick={() => void submit()} data-testid="hand-off-review">
          {busy ? (clones ? 'Cloning…' : 'Checking…') : 'Review'}
        </Button>
      </DialogFooter>
    </>
  );
}
