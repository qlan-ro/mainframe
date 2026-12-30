import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { STATE_WORDS, StateWord } from '@/features/shared/StateWord';
import { FadeLabel } from '@/components/ui/fade-label';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { useAskReason } from '../data/use-ask-reason';
import { AskState } from '../parts/AskState';
import { STEP_STATUS_META, type RowState } from './status-meta';

interface Props {
  testId: string;
  status: RowState;
  /** The agent session that asks, when it is not the run itself. */
  agentId?: string;
  label: string;
  preview?: ReactNode;
  keptGoing?: boolean;
  trailing?: ReactNode;
  children?: ReactNode;
  open?: boolean;
  toggle?: () => void;
}

export function StateMark({ status, agentId, className }: Pick<Props, 'status' | 'agentId'> & { className?: string }) {
  const { Icon, iconClass, label } = STEP_STATUS_META[status];
  const reason = useAskReason(status === 'attention' ? agentId : undefined);
  return (
    <span
      role="img"
      aria-label={label ?? STATE_WORDS[reason]}
      data-status={status}
      className={cn('grid size-5 shrink-0 place-items-center', iconClass, className)}
    >
      {Icon ? <Icon size={15} aria-hidden /> : <Spinner aria-hidden className="size-4" />}
    </span>
  );
}

function RowTitle({ agentId, status, label, preview, keptGoing, trailing, open, toggle }: Props) {
  return (
    <>
      <StateMark status={status} agentId={agentId} />
      {status === 'attention' ? (
        <span className="min-w-0 font-medium wrap-anywhere">{label}</span>
      ) : (
        <FadeLabel className="font-medium">{label}</FadeLabel>
      )}
      {preview && <FadeLabel className="flex-1 text-meta text-muted-foreground">{preview}</FadeLabel>}
      <span className="ml-auto flex shrink-0 items-center gap-2 text-meta">
        {status === 'failed' && <StateWord state="failed" />}
        {status === 'unstarted' && STEP_STATUS_META.unstarted.label}
        {keptGoing && 'Kept going'}
        {status === 'attention' && <AskState chatId={agentId} />}
        {trailing}
        <ChevronRight
          size={14}
          aria-hidden
          className={cn(
            'opacity-0',
            toggle && 'group-hover:opacity-100 group-focus-visible:opacity-100',
            open && 'rotate-90',
          )}
        />
      </span>
    </>
  );
}

export function RunRow(props: Props) {
  const { testId, status, open, toggle, children } = props;
  const style = cn(
    'group flex min-h-8 w-full min-w-0 items-center gap-2 rounded-md text-left text-body',
    ['skipped', 'upcoming', 'unstarted'].includes(status) && 'text-muted-foreground',
  );
  return (
    <div id={testId} data-testid={testId}>
      {toggle ? (
        <button
          type="button"
          className={cn(style, 'hover:bg-accent focus-visible:focus-line-inset')}
          data-testid={`${testId}-toggle`}
          aria-expanded={open}
          onClick={toggle}
        >
          <RowTitle {...props} />
        </button>
      ) : (
        <div className={style}>
          <RowTitle {...props} />
        </div>
      )}
      {children && <div className="ml-7 min-w-0">{children}</div>}
    </div>
  );
}
