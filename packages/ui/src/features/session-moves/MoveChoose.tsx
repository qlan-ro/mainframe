/** Who gets the chat, and one sentence on where it goes on there. */
import { workerInSentence } from '@/lib/daemon/local-target';
import type { CloneProgress } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { HandOffRequest } from './hand-off-request';
import type { useChoice } from './use-choice';
import { allTargets, targetId, targetLabel, type Target, type Targets } from './use-hand-off-targets';
import { Field, WorkerFailed, WorkerFields } from './WorkerFields';
import { WorkerOption } from './WorkerOption';

type Choice = ReturnType<typeof useChoice>;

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

/** The boxes it stands for take the focus from Change. */
const focusProject = () => requestAnimationFrame(() => document.getElementById('hand-off-project')?.focus());

function Landing({ worker, choice, disabled }: { worker: string; choice: Choice; disabled: boolean }) {
  const { options, choice: landing, change } = choice;
  const project = options?.projects.find((p) => landing && 'projectId' in landing && p.id === landing.projectId);
  const provider = options?.adapters.find((a) => a.id === landing?.adapterId);
  return (
    <div className="flex items-start justify-between gap-3" data-testid="hand-off-landing">
      <p className="min-w-0 text-sm text-muted-foreground wrap-anywhere">
        Continues in <span className="font-medium text-foreground">{project?.name ?? 'the project'}</span> with{' '}
        <span className="font-medium text-foreground">{provider?.name}</span>, on the account signed in on{' '}
        {workerInSentence(worker)}.
      </p>
      <Button
        variant="ghost"
        size="xs"
        className="-mr-2 text-accent-ink"
        aria-label="Change project or provider"
        disabled={disabled}
        onClick={() => {
          change();
          focusProject();
        }}
        data-testid="hand-off-change"
      >
        Change
      </Button>
    </div>
  );
}

interface MoveChooseProps {
  request: HandOffRequest;
  choice: Choice;
  cloning?: CloneProgress;
  disabled: boolean;
  reconnect: () => void;
}

export function MoveChoose({ request, choice, cloning, disabled, reconnect }: MoveChooseProps) {
  const { targets, target, retarget, failed, settled, fields } = choice;
  const wanted = request.suggestion?.target?.name;
  const worker = target?.kind === 'worker' ? target.worker.label : undefined;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <TargetSelect targets={targets} value={target && targetId(target)} disabled={disabled} onChange={retarget} />
      {wanted && !target && targets.settled && (
        <p className="text-xs text-muted-foreground" data-testid="hand-off-unknown-target">
          The agent suggested {wanted}, which isn’t available. Choose where the chat goes.
        </p>
      )}
      {worker && failed && <WorkerFailed text={failed} retry={reconnect} />}
      {worker && !failed && settled && <Landing worker={worker} choice={choice} disabled={disabled} />}
      {worker && !failed && !settled && (
        <WorkerFields worker={worker} {...fields} cloning={cloning} disabled={disabled} />
      )}
      {target?.kind === 'member' && (
        <p className="text-sm text-muted-foreground" data-testid="hand-off-person-note">
          {target.member.name} has to accept. They continue on their own worker and pay for it from then on.
        </p>
      )}
    </div>
  );
}
