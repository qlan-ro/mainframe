import { Spinner } from '@/components/ui/spinner';
import { ArrowDown, ArrowUp, Check, CircleAlert, X, type LucideIcon } from 'lucide-react';
import type { BranchInfo } from '@qlan-ro/mainframe-types';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { FadeLabel } from '@/components/ui/fade-label';
import { cn } from '@/lib/utils';
import type { PushRejection } from './use-branch-actions';

interface SyncRowProps {
  rejection?: PushRejection;
  branch: BranchInfo | undefined;
  remotes: string[];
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

const remoteOf = (name: string | undefined) => name?.slice(0, name.indexOf('/'));

function nextStep({ rejection, branch, remotes, checking, failed, retry, onPull, onPush }: SyncRowProps): SyncStep {
  if (rejection)
    return {
      Icon: CircleAlert,
      label: `Retry push to ${rejection.branch}`,
      detail: rejection.reason,
      run: () => onPush(rejection.branch),
    };
  const name = branch?.name ?? '';
  const remote = remoteOf(branch?.tracking ?? remotes[0]);
  const checked = `${name}, checked just now`;
  if (checking) return { Icon: Check, label: `Checking ${remote ?? 'for changes'}…`, detail: name };
  if (failed)
    return {
      Icon: CircleAlert,
      label: `Couldn’t reach ${remote ?? 'the remote'}`,
      detail: 'Nothing was updated. Try again',
      run: retry,
    };
  if (branch && !branch.tracking)
    return {
      Icon: ArrowUp,
      label: `Publish ${name}`,
      detail: remote ? `Not on ${remote} yet` : 'Not pushed yet',
      run: () => onPush(name),
    };
  if (branch?.behind) {
    const detail = branch.ahead ? `Merges them with your ${branch.ahead} on ${name}` : checked;
    return { Icon: ArrowDown, label: `Pull ${commits(branch.behind)}`, detail, run: () => onPull(name) };
  }
  if (branch?.ahead)
    return { Icon: ArrowUp, label: `Push ${commits(branch.ahead)}`, detail: checked, run: () => onPush(name) };
  return branch
    ? { Icon: Check, label: 'Up to date', detail: checked, run: retry }
    : { Icon: Check, label: 'Sync', detail: '' };
}

function blocked({ busy, checking, branch }: SyncRowProps, run: SyncStep['run']) {
  if (busy) return 'Another Git action is running.';
  if (!run && !checking && !branch) return 'No branch is selected.';
}

/** The one thing to do next with the current branch: check again, publish, pull or push. */
export function SyncRow(props: SyncRowProps) {
  const { Icon, label, detail, run } = nextStep(props);
  const failed = !!props.rejection || (props.failed && !props.checking);
  const { rejection } = props;
  return (
    <div className="flex items-center">
      <DropdownMenuItem
        className="min-w-0 flex-1"
        data-testid="git-sync"
        disabledReason={blocked(props, run)}
        onSelect={(event) => {
          event.preventDefault();
          run?.();
        }}
      >
        {props.checking && !props.rejection ? (
          <Spinner aria-hidden className="size-3.5" />
        ) : (
          <Icon className={cn('size-3.5', failed && 'text-fail!')} />
        )}
        <span className="flex min-w-0 flex-1 flex-col">
          <FadeLabel>{label}</FadeLabel>
          {detail && (
            <FadeLabel className={failed ? 'text-xs text-fail' : 'text-xs text-muted-foreground'}>{detail}</FadeLabel>
          )}
        </span>
      </DropdownMenuItem>
      {rejection && (
        <DropdownMenuItem
          data-testid="git-dismiss-push"
          aria-label="Dismiss push error"
          onSelect={(event) => {
            event.preventDefault();
            rejection.dismiss();
          }}
        >
          <X aria-hidden />
        </DropdownMenuItem>
      )}
    </div>
  );
}
