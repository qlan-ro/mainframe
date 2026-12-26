import { AgentState } from '../sidebar-list/AgentState';
import { StateWord } from '@/features/shared/StateWord';
import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { FadeLabel } from '@/components/ui/fade-label';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { STEP_STATUS_META, type RowState } from './status-meta';

interface Props {
  testId: string;
  status: RowState;
  agentId?: string;
  label: string;
  preview?: string;
  keptGoing?: boolean;
  trailing?: ReactNode;
  children?: ReactNode;
  open?: boolean;
  toggle?: () => void;
}

function RowTitle({ agentId, status, label, preview, keptGoing, trailing, open, toggle }: Props) {
  const { Icon, iconClass, label: state } = STEP_STATUS_META[status];
  return (
    <>
      <span
        role="img"
        aria-label={state}
        data-status={status}
        className={cn('grid size-5 shrink-0 place-items-center', iconClass)}
      >
        {Icon ? <Icon size={15} aria-hidden /> : <Spinner aria-hidden className="size-4" />}
      </span>
      {status === 'attention' ? (
        <span className="min-w-0 font-medium wrap-anywhere">{label}</span>
      ) : (
        <FadeLabel className="font-medium">{label}</FadeLabel>
      )}
      {preview && <span className="min-w-0 flex-1 truncate text-meta text-muted-foreground">{preview}</span>}
      <span className="ml-auto flex shrink-0 items-center gap-2 text-meta">
        {status === 'failed' && <span className="text-fail">Failed</span>}
        {keptGoing && 'Kept going'}
        {status === 'attention' && (agentId ? <AgentState chatId={agentId} /> : <StateWord state="question" />)}
        {trailing}
        {toggle && (
          <ChevronRight
            size={14}
            aria-hidden
            className={cn('opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100', open && 'rotate-90')}
          />
        )}
      </span>
    </>
  );
}

export function RunRow(props: Props) {
  const { testId, status, open, toggle, children } = props;
  const style = cn(
    'group flex min-h-8 w-full min-w-0 items-center gap-2 rounded-md text-left text-body',
    (status === 'skipped' || status === 'upcoming') && 'text-muted-foreground',
  );
  return (
    <div data-testid={testId}>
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
