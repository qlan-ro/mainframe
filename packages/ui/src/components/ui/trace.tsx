import * as React from 'react';
import { cn } from '@/lib/utils';
import { Slot } from 'radix-ui';

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ChevronRightIcon } from 'lucide-react';
import { useCutLabel } from './trace-cut-label';

function Trace({ asChild, className, ...props }: React.ComponentProps<'div'> & { asChild?: boolean }) {
  const Component = asChild ? Slot.Root : 'div';
  return (
    <Component
      data-slot="trace"
      className={cn(
        'flex w-full min-w-0 flex-col gap-2',
        !asChild &&
          '*:has-[>[data-slot=trace-line]]:flex *:has-[>[data-slot=trace-line]]:w-fit *:has-[>[data-slot=trace-line]]:max-w-full *:has-[>[data-slot=trace-line]]:min-w-0 *:has-[>[data-slot=trace-line]]:rounded-md *:has-[>[data-slot=trace-line]]:text-left *:has-[>[data-slot=trace-line]]:outline-none *:has-[>[data-slot=trace-line]]:focus-visible:focus-line-inset',
        className,
      )}
      {...props}
    />
  );
}

const STATUS_LABEL = {
  running: 'In progress',
  error: 'Failed',
  pending: 'To do',
  warn: 'Needs attention',
  stopped: 'Stopped',
};

export type TraceStatus = keyof typeof STATUS_LABEL;

function TraceLine({
  className,
  status,
  statusLabel = status && STATUS_LABEL[status],
  children,
  ...props
}: React.ComponentProps<'span'> & {
  status?: TraceStatus;
  statusLabel?: string;
}) {
  return (
    <span
      data-slot="trace-line"
      data-status={status}
      className={cn(
        'flex w-fit max-w-full min-w-0 items-center gap-2 text-sm text-muted-foreground transition-colors in-[a,button]:cursor-pointer in-[a:hover,button:hover]:text-foreground data-[status=error]:text-fail data-[status=error]:in-[a:hover,button:hover]:text-fail data-[status=warn]:text-warning data-[status=warn]:in-[a:hover,button:hover]:text-warning data-[status=stopped]:text-muted-foreground data-[status=stopped]:in-[a:hover,button:hover]:text-muted-foreground data-[status=pending]:opacity-60 data-[status=running]:*:data-[slot=trace-title]:shimmer',
        className,
      )}
      {...props}
    >
      {statusLabel && (
        <>
          <span className="sr-only">{statusLabel}:</span>{' '}
        </>
      )}
      {children}
    </span>
  );
}

function TraceIcon({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="trace-icon"
      aria-hidden="true"
      className={cn(
        "flex size-4 shrink-0 items-center justify-center [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 [[data-slot=trace-title]~&]:-ml-1",
        className,
      )}
      {...props}
    />
  );
}

/** Only a cut-off text runs into the end padding, which is what fades. The margin gives most of it back to the row. */
const TITLE_FADE = '-mr-2 min-w-0 overflow-hidden pr-3 whitespace-nowrap mask-r-from-[calc(100%-0.75rem)]';

function TraceTitle({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span data-slot="trace-title" className={cn(TITLE_FADE, 'motion-reduce:shimmer-none', className)} {...props} />
  );
}

function TraceDescription({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="trace-description"
      className={cn('shrink-0 text-muted-foreground tabular-nums', className)}
      {...props}
    />
  );
}

function TraceCollapsible({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Collapsible>, 'asChild' | 'open'> &
  (
    | { open?: undefined }
    | {
        open: boolean;
        onOpenChange: NonNullable<React.ComponentProps<typeof Collapsible>['onOpenChange']>;
      }
  )) {
  return (
    <Collapsible data-slot="trace-collapsible" className={cn('flex w-full min-w-0 flex-col', className)} {...props} />
  );
}

function TraceCollapsibleTrigger({
  className,
  children,
  quietChevron = false,
  name,
  ...props
}: Omit<React.ComponentProps<typeof CollapsibleTrigger>, 'asChild' | 'name'> & {
  quietChevron?: boolean;
  /** Shown over a title that is cut off. Its own words when absent. */
  name?: string;
}) {
  const { handlers, label } = useCutLabel(name);
  return (
    <CollapsibleTrigger
      data-slot="trace-collapsible-trigger"
      className={cn(
        'group/trace-collapsible-trigger relative flex w-fit max-w-full min-w-0 cursor-pointer items-center gap-1 rounded-md text-left text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:focus-line-inset has-[[data-status=error]]:text-fail has-[[data-status=warn]]:text-warning has-[[data-status=stopped]]:text-muted-foreground',
        className,
      )}
      {...handlers}
      {...props}
    >
      {children}
      {label}
      <TraceIcon
        className={cn(
          'transition-transform motion-reduce:transition-none group-aria-expanded/trace-collapsible-trigger:rotate-90',
          quietChevron &&
            'opacity-0 group-hover/trace-collapsible-trigger:opacity-100 group-focus-visible/trace-collapsible-trigger:opacity-100 group-aria-expanded/trace-collapsible-trigger:opacity-100',
        )}
      >
        <ChevronRightIcon />
      </TraceIcon>
    </CollapsibleTrigger>
  );
}

function TraceCollapsibleContent({
  keepMounted = false,
  inset = true,
  guide = true,
  animate = true,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof CollapsibleContent>, 'asChild'> & {
  keepMounted?: boolean;
  inset?: boolean;
  /** The guide line beside an inset list of steps; off for a body that carries its own border (code, a diff, a terminal). */
  guide?: boolean;
  /** The height animation; off where something else holds the row in place (the transcript's row anchor). */
  animate?: boolean;
}) {
  return (
    <CollapsibleContent
      data-slot="trace-collapsible-content"
      forceMount={keepMounted ? true : undefined}
      className={cn(
        'min-w-0',
        keepMounted && 'data-closed:hidden',
        !inset && className,
        inset &&
          animate &&
          'overflow-hidden duration-200 [--radix-accordion-content-height:var(--radix-collapsible-content-height)] motion-safe:data-open:animate-accordion-down motion-safe:data-closed:animate-accordion-up',
      )}
      {...props}
    >
      {inset ? (
        <div
          data-slot="trace-collapsible-content-inner"
          className={cn(
            'mt-2 mb-1 min-w-0 pr-1 pl-4 leading-relaxed wrap-break-word text-muted-foreground',
            guide ? 'ml-[calc(--spacing(2)-1px)] border-l' : 'ml-2',
            className,
          )}
        >
          {children}
        </div>
      ) : (
        children
      )}
    </CollapsibleContent>
  );
}

export {
  Trace,
  TraceLine,
  TraceIcon,
  TraceTitle,
  TraceDescription,
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
};
