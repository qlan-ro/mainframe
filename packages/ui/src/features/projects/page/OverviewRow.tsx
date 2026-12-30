import type { ReactNode } from 'react';
import { FadeLabel } from '@/components/ui/fade-label';
import { cn } from '@/lib/utils';

export interface Lane {
  id: string;
  text: string;
  /** Said before the text, in red. */
  failed?: string;
  /** What the label's tooltip says instead of the text, when the text is only its start. */
  tooltip?: ReactNode;
  /** The lane's width on a wide page. One with another lane after it needs a fixed one to line up from row to row. */
  className: string;
}

/** Every list that names a project gives it the same lane. */
export const projectLane = (text: string): Lane => ({ id: 'project', text, className: 'w-36' });

interface OverviewRowProps {
  testId: string;
  icon?: ReactNode;
  title: ReactNode;
  titleClassName?: string;
  lanes?: readonly Lane[];
  /** Marks a row that is new to the person. False keeps the mark's place, for a read row among new ones. */
  unread?: boolean;
  /** Shown while the row is hovered or focused, or always when nothing else in it takes the focus. They take the title's width, never a lane's. */
  actions?: ReactNode;
  /** Absent for a row that opens nothing. */
  onOpen?: () => void;
  /** Keeps the lanes under the title on a wide page too, for a lane that holds a sentence. */
  stacked?: boolean;
}

const STRETCHED = "after:absolute after:inset-0 after:rounded-[7px] after:content-['']";

const STACKED_WRAP = 'stacked:whitespace-normal stacked:wrap-anywhere';

function RowTitle({ testId, title, titleClassName, unread, onOpen }: OverviewRowProps) {
  const text = (
    <FadeLabel className={cn('relative z-1 block', STACKED_WRAP, unread && 'font-medium', titleClassName)}>
      {title}
    </FadeLabel>
  );
  if (onOpen)
    return (
      <button
        type="button"
        data-testid={`${testId}-open`}
        onClick={onOpen}
        className={cn('min-w-0 text-left outline-none focus-visible:after:focus-line-inset', STRETCHED)}
      >
        {text}
      </button>
    );
  return <span className="min-w-0">{text}</span>;
}

const GRID = {
  icon: 'grid-cols-[1rem_minmax(0,1fr)_auto_auto] stacked:grid-cols-[1rem_minmax(0,1fr)_auto]',
  plain: 'grid-cols-[minmax(0,1fr)_auto_auto] stacked:grid-cols-[minmax(0,1fr)_auto]',
};

function UnreadDot({ unread }: { unread: boolean }) {
  return (
    <>
      <span
        aria-hidden
        className={cn(
          'size-2 shrink-0 self-center rounded-full stacked:ml-1.5 stacked:inline-block',
          unread ? 'bg-accent-fill' : 'stacked:hidden',
        )}
      />
      {unread && <span className="sr-only">Unread</span>}
    </>
  );
}

function Lanes({
  lanes,
  unread,
  onOpen,
  className,
}: Pick<OverviewRowProps, 'onOpen' | 'unread'> & { lanes: readonly Lane[]; className: string }) {
  return (
    <span
      className={cn(
        'col-[-2/-1] row-start-1 flex min-w-0 gap-3 text-meta text-muted-foreground tabular-nums stacked:row-start-2 stacked:block',
        className,
      )}
    >
      {lanes.map(({ id, text, failed, tooltip, className: width }) => (
        <FadeLabel
          key={id}
          onClick={onOpen}
          tooltip={tooltip}
          className={cn(
            "relative z-1 text-right stacked:inline stacked:not-first:not-empty:before:mx-1 stacked:not-first:not-empty:before:content-['·']",
            STACKED_WRAP,
            width,
          )}
        >
          {failed && <span className="font-medium text-fail">{failed}</span>}
          {failed && text && ' '}
          {text}
        </FadeLabel>
      ))}
      {unread !== undefined && <UnreadDot unread={unread} />}
    </span>
  );
}

/** One line on a wide page. On a narrow one the lanes move under the title, so nothing is cut or dropped. */
export function OverviewRow(props: OverviewRowProps) {
  const { testId, icon, lanes = [], unread, actions, onOpen, stacked } = props;
  const plain = icon === undefined;
  return (
    <li
      data-testid={testId}
      data-stacked={stacked || undefined}
      className={cn(
        'group/row relative -mx-2 grid min-h-7.5 items-center gap-x-2.5 rounded-[7px] px-2 text-body stacked:py-1',
        plain ? GRID.plain : GRID.icon,
        (onOpen || actions) && 'hover:bg-sidebar-accent',
      )}
    >
      {!plain && (
        <span className="flex h-5 items-center justify-center self-center text-muted-foreground stacked:self-start [&>svg]:size-4">
          {icon}
        </span>
      )}
      <RowTitle {...props} />
      <span
        className={cn(
          'relative z-2 flex items-center gap-0.5',
          onOpen &&
            'hidden has-[[data-session-link]]:flex group-focus-within/row:flex group-hover/row:flex [@media(hover:none)]:flex',
        )}
      >
        {actions}
      </span>
      {lanes.some(({ text, failed }) => text || failed) && (
        <Lanes
          lanes={lanes}
          unread={unread}
          onOpen={onOpen}
          className={plain ? 'stacked:col-[1/-1]' : 'stacked:col-[2/-1]'}
        />
      )}
    </li>
  );
}
