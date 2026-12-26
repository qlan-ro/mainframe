import { Spinner } from '@/components/ui/spinner';
import { ArrowDown, ArrowUp, Check, CircleAlert, type LucideIcon } from 'lucide-react';
import type { BranchInfo } from '@qlan-ro/mainframe-types';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { FadeLabel } from '@/components/ui/fade-label';

interface SyncRowProps {
  branch: BranchInfo | undefined;
  busy: boolean;
  checking: boolean;
  failed: boolean;
  retry: () => void;
  onPull: (branch: string) => void;
  onPush: (branch: string) => void;
}

interface SyncStep {
  Icon: LucideIcon;
  label: string;
  detail: string;
  run?: () => void;
}

const commits = (count: number) => `${count} commit${count === 1 ? '' : 's'}`;

function nextStep({ branch, checking, failed, retry, onPull, onPush }: SyncRowProps): SyncStep {
  const name = branch?.name ?? '';
  if (checking) return { Icon: Check, label: 'Checking for changes…', detail: name };
  if (failed)
    return {
      Icon: CircleAlert,
      label: 'Couldn’t check for changes',
      detail: 'Nothing was updated. Retry',
      run: retry,
    };
  if (branch && !branch.tracking)
    return { Icon: ArrowUp, label: `Publish ${name}`, detail: 'Not pushed yet', run: () => onPush(name) };
  if (branch?.behind) {
    const detail = branch.ahead ? `Merges them with your ${branch.ahead} on ${name}` : name;
    return { Icon: ArrowDown, label: `Pull ${commits(branch.behind)}`, detail, run: () => onPull(name) };
  }
  if (branch?.ahead)
    return { Icon: ArrowUp, label: `Push ${commits(branch.ahead)}`, detail: name, run: () => onPush(name) };
  return { Icon: Check, label: 'Up to date', detail: name };
}

/** The one thing to do next with the current branch: check again, publish, pull or push. */
export function SyncRow(props: SyncRowProps) {
  const { Icon, label, detail, run } = nextStep(props);
  const failed = props.failed && !props.checking;
  return (
    <DropdownMenuItem
      data-testid="git-sync"
      disabledReason={
        props.busy
          ? 'Another Git action is running.'
          : !run
            ? props.checking
              ? 'Wait for Git to finish checking.'
              : props.branch
                ? 'There are no commits to pull or push.'
                : 'No branch is selected.'
            : undefined
      }
      onSelect={(event) => {
        event.preventDefault();
        run?.();
      }}
    >
      {props.checking ? <Spinner aria-hidden className="size-3.5" /> : <Icon className="size-3.5" />}
      <span className="flex min-w-0 flex-1 flex-col">
        <FadeLabel>{label}</FadeLabel>
        {detail && (
          <FadeLabel className={failed ? 'text-xs text-fail' : 'text-xs text-muted-foreground'}>{detail}</FadeLabel>
        )}
      </span>
    </DropdownMenuItem>
  );
}
