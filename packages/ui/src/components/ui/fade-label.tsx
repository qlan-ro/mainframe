import * as React from 'react';
import { Tooltip, TooltipTrigger, TooltipContent } from './tooltip';
import { useIsTruncated } from '@/lib/ui/use-is-truncated';
import { cn } from '@/lib/utils';

interface FadeLabelProps extends React.ComponentPropsWithoutRef<'span'> {
  tooltipDelay?: number;
  tooltipSide?: React.ComponentProps<typeof TooltipContent>['side'];
  tooltip?: React.ReactNode;
  contentClassName?: string;
  skipDelayDuration?: number;
  disableHoverableContent?: boolean;
}

function useLabelFocus(ref: React.RefObject<HTMLSpanElement | null>, enabled: boolean) {
  const [nested, setNested] = React.useState(false);
  const [focused, setFocused] = React.useState(false);
  React.useLayoutEffect(() => {
    const parent = ref.current?.parentElement?.closest<HTMLElement>('button,a[href],[tabindex],[role="button"]');
    setNested(!!parent);
    if (!enabled || !parent) return;
    const focus = () => setFocused(true);
    const blur = () => setFocused(false);
    parent.addEventListener('focus', focus);
    parent.addEventListener('blur', blur);
    return () => {
      parent.removeEventListener('focus', focus);
      parent.removeEventListener('blur', blur);
    };
  }, [enabled, ref]);
  return { nested, focused, setFocused };
}

export function FadeLabel({
  className,
  children,
  tooltipDelay,
  tooltipSide = 'bottom',
  tooltip,
  contentClassName,
  skipDelayDuration,
  disableHoverableContent,
  ...props
}: FadeLabelProps) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const clipped = useIsTruncated(ref, children);
  const enabled = clipped || (tooltip != null && tooltip !== children);
  const [hovered, setHovered] = React.useState(false);
  const { nested, focused, setFocused } = useLabelFocus(ref, enabled);
  return (
    <Tooltip
      open={enabled && (hovered || focused)}
      onOpenChange={(next) => {
        setHovered(next);
        if (!next) setFocused(false);
      }}
      delayDuration={tooltipDelay}
      skipDelayDuration={skipDelayDuration}
      disableHoverableContent={disableHoverableContent}
    >
      <TooltipTrigger asChild>
        <span
          ref={ref}
          data-slot="fade-label"
          data-truncated={clipped || undefined}
          tabIndex={enabled && !nested ? 0 : undefined}
          className={cn(
            'block min-w-0 overflow-hidden whitespace-nowrap focus-visible:focus-line-inset',
            clipped && 'truncate-fade',
            className,
          )}
          {...props}
        >
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent
        side={tooltipSide}
        className={cn('max-w-[min(60ch,80vw)] [overflow-wrap:anywhere]', contentClassName)}
      >
        {tooltip ?? children}
      </TooltipContent>
    </Tooltip>
  );
}
