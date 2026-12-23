/** RunRow — the frame every run row shares: status mark, verb icon, label and the line to the next row. */
import type { ReactNode } from 'react';
import { Hint } from '@/components/ui/hint';
import { cn } from '@/lib/utils';
import type { AutomationStepStatus } from '../contract';
import { VERB_META, type VerbKind } from '../editor/verb-meta';
import { STEP_STATUS_META } from './status-meta';

function StatusMark({ status, nested }: { status: AutomationStepStatus; nested: boolean }) {
  const meta = STEP_STATUS_META[status];
  return (
    <span
      role="img"
      aria-label={meta.label}
      data-status={status}
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full',
        nested ? 'size-[18px]' : 'size-[22px]',
        meta.dotClass,
      )}
    >
      {meta.Icon ? (
        <meta.Icon size={nested ? 10 : 12} className={meta.iconClass} aria-hidden />
      ) : (
        <span
          aria-hidden
          className="size-2.5 animate-spin rounded-full border-[1.5px] border-primary border-t-transparent"
        />
      )}
    </span>
  );
}

function KeptGoingBadge({ testId }: { testId: string }) {
  return (
    <Hint label="This step failed but the automation kept going">
      <span
        data-testid={testId}
        className="inline-flex h-[18px] shrink-0 items-center rounded-full bg-warning-surface px-[8px] text-xs font-semibold text-muted-foreground"
      >
        Kept going
      </span>
    </Hint>
  );
}

export interface RunRowProps {
  testId: string;
  kind: VerbKind;
  status: AutomationStepStatus;
  label: string;
  keptGoing: boolean;
  /** A row inside a block: a smaller mark and no line to the next row. */
  nested: boolean;
  isLast: boolean;
  /** Right end of the header line. */
  trailing?: ReactNode;
  children?: ReactNode;
}

export function RunRow({ testId, kind, status, label, keptGoing, nested, isLast, trailing, children }: RunRowProps) {
  const verb = VERB_META[kind];
  const connected = !nested && !isLast;
  return (
    <div data-testid={testId} className={cn('flex', nested ? 'gap-2' : 'gap-[11px]')}>
      <div className="flex shrink-0 flex-col items-center">
        <span className="flex h-[28px] items-center">
          <StatusMark status={status} nested={nested} />
        </span>
        {connected && <span aria-hidden className="min-h-[14px] w-[2px] flex-1 bg-border" />}
      </div>
      <div className={cn('min-w-0 flex-1', connected && 'pb-3.5')}>
        <div className="flex min-h-[28px] flex-wrap items-center gap-x-[8px]">
          <span className="flex min-w-0 flex-1 basis-[80px] items-center gap-[8px]">
            <verb.icon size={14} className={cn('shrink-0', verb.iconClass)} aria-hidden />
            <span
              className={cn(
                'min-w-0 text-sm font-semibold',
                status === 'skipped' ? 'text-muted-foreground' : 'text-foreground',
              )}
            >
              {label}
            </span>
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-[8px]">
            {keptGoing && <KeptGoingBadge testId={`${testId}-kept-going`} />}
            {trailing}
          </span>
        </div>
        {children}
      </div>
    </div>
  );
}
