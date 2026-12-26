import { useMemo } from 'react';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useRemoteDaemons } from '@/features/daemon/use-daemon-registry';
import { FadeLabel } from '@/components/ui/fade-label';
import { LOCAL_WORKER } from './placement-store';

export interface WorkerChoice {
  id: string;
  label: string;
}

const FOLLOW = 'default';

/** This Mac and every paired personal worker. Signing in to Cloud adds nothing here. */
export function useWorkerChoices(): WorkerChoice[] {
  const remotes = useRemoteDaemons();
  return useMemo(
    () => [{ id: LOCAL_WORKER, label: 'This Mac' }, ...remotes.map((m) => ({ id: m.id, label: m.label }))],
    [remotes],
  );
}

export const choiceLabel = (choices: WorkerChoice[], id: string) =>
  choices.find((c) => c.id === id)?.label ?? 'Unpaired worker';

interface Props {
  label: string;
  note?: string;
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

export function WorkerPicker({ label, testId, choices, value, defaultWorker, disabled, plain, onChange }: Props) {
  const options = [...choices];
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
            : 'w-56 shrink-0'
        }
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent align={plain ? 'end' : 'start'} className={plain ? 'w-auto min-w-44' : undefined}>
        {defaultWorker != null && (
          <SelectItem value={FOLLOW} data-testid={`${testId}-default`}>
            Default · {choiceLabel(choices, defaultWorker)}
          </SelectItem>
        )}
        {options.map((c) => (
          <SelectItem key={c.id} value={c.id} data-testid={`${testId}-${c.id}`}>
            {c.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function WorkerSelect(props: Props) {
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
