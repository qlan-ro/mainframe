import { useMemo } from 'react';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useRemoteDaemons } from '@/features/daemon/use-daemon-registry';
import { FadeLabel } from '@/components/ui/fade-label';
import { useWorkerSessions } from '@/features/sessions/runtime/worker-sessions';
import { LOCAL_WORKER } from './placement-store';

export interface WorkerChoice {
  id: string;
  label: string;
  offline?: boolean;
}

const FOLLOW = 'default';

/** This Mac and every paired personal worker. Signing in to Cloud adds nothing here. */
export function useWorkerChoices(): WorkerChoice[] {
  const remotes = useRemoteDaemons();
  const workers = useWorkerSessions((s) => s.workers);
  return useMemo(
    () => [
      { id: LOCAL_WORKER, label: 'This Mac' },
      ...remotes.map((m) => ({ id: m.id, label: m.label, offline: workers[m.id]?.online === false })),
    ],
    [remotes, workers],
  );
}

export const choiceLabel = (choices: WorkerChoice[], id: string) =>
  choices.find((c) => c.id === id)?.label ?? 'Unpaired worker';

interface Props {
  label: string;
  note?: string;
  /** Puts the field under its label, across the whole width. */
  stacked?: boolean;
  testId: string;
  choices: WorkerChoice[];
  /** A worker id; absent follows the default. */
  value?: string;
  /** Offers "Default · …" when the setting can follow the default worker. */
  defaultWorker?: string;
  disabled?: boolean;
  /** Without a field's border, for the end of a heading. */
  plain?: boolean;
  onChange: (workerId: string | undefined) => void;
}

const Offline = () => <span className="ml-auto shrink-0 font-normal text-muted-foreground">Offline</span>;

export function WorkerPicker({
  label,
  testId,
  choices,
  value,
  defaultWorker,
  disabled,
  plain,
  stacked,
  onChange,
}: Props) {
  const options: WorkerChoice[] = [...choices];
  if (value && !choices.some((c) => c.id === value)) options.push({ id: value, label: 'Unpaired worker' });
  return (
    <Select
      value={value ?? FOLLOW}
      disabled={disabled}
      onValueChange={(next) => onChange(next === FOLLOW ? undefined : next)}
    >
      <SelectTrigger
        aria-label={label}
        data-testid={testId}
        className={
          plain
            ? 'h-7 min-w-0 border-transparent px-1.5 text-foreground shadow-none hover:bg-sidebar-accent dark:bg-transparent'
            : stacked
              ? 'w-full'
              : 'w-56 shrink-0'
        }
      >
        <SelectValue />
        {options.find((c) => c.id === (value ?? defaultWorker))?.offline && <Offline />}
      </SelectTrigger>
      <SelectContent align={plain ? 'end' : 'start'} className={plain ? 'w-auto min-w-44' : undefined}>
        {defaultWorker != null && (
          <SelectItem value={FOLLOW} data-testid={`${testId}-default`}>
            Default · {choiceLabel(choices, defaultWorker)}
          </SelectItem>
        )}
        {options.map((c) => (
          <SelectItem key={c.id} value={c.id} aside={c.offline && <Offline />} data-testid={`${testId}-${c.id}`}>
            {c.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function WorkerSelect(props: Props) {
  if (props.stacked)
    return (
      <div className="grid gap-1.5">
        <Label className="grid gap-1.5">
          {props.label}
          <WorkerPicker {...props} />
        </Label>
        {props.note && <p className="text-meta text-muted-foreground">{props.note}</p>}
      </div>
    );
  return (
    <Label className="flex items-center justify-between gap-3">
      <span className="flex min-w-0 flex-col gap-0.5">
        <FadeLabel>{props.label}</FadeLabel>
        {props.note && <span className="text-meta leading-normal font-normal text-muted-foreground">{props.note}</span>}
      </span>
      <WorkerPicker {...props} />
    </Label>
  );
}
