import * as React from 'react';
import { Tooltip, TooltipTrigger, TooltipContent } from './tooltip';
import { useIsTruncated } from '@/lib/ui/use-is-truncated';
import { cn } from '@/lib/utils';

interface FadeLabelProps extends React.ComponentPropsWithoutRef<'span'> {
  tooltipDelay?: number;
  tooltipSide?: React.ComponentProps<typeof TooltipContent>['side'];
  tooltip?: React.ReactNode;
  contentClassName?: string;
  disableHoverableContent?: boolean;
}

/** What a label belongs to: a control or a focusable row. A page, dialog or menu around it can take the focus too, but
 *  is no reason to open every label inside. */
const OWNER = [
  'button',
  'a[href]',
  '[role=button]',
  ...['link', 'option', 'menuitem', 'menuitemradio', 'menuitemcheckbox', 'tab', 'treeitem', 'row', 'listitem'].map(
    (role) => `[role=${role}][tabindex]`,
  ),
  'li[tabindex]',
  'tr[tabindex]',
  '[cmdk-item]',
].join();

/** Whether the control around the label has the keyboard focus. A press focuses it too, and opens nothing. */
function useOwnerFocus(ref: React.RefObject<HTMLSpanElement | null>, enabled: boolean) {
  const [nested, setNested] = React.useState(false);
  const [focused, setFocused] = React.useState(false);
  React.useLayoutEffect(() => {
    const owner = ref.current?.parentElement?.closest<HTMLElement>(OWNER);
    setNested(!!owner);
    if (!enabled || !owner) return;
    const listening = new AbortController();
    let pressed = false;
    owner.addEventListener('pointerdown', () => (pressed = true), listening);
    // A native drag ends the press with a cancel.
    for (const end of ['pointerup', 'pointercancel'])
      document.addEventListener(end, () => (pressed = false), listening);
    owner.addEventListener('focus', () => setFocused(!pressed), listening);
    owner.addEventListener('blur', () => setFocused(false), listening);
    return () => {
      listening.abort();
      setFocused(false);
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
  disableHoverableContent,
  ...props
}: FadeLabelProps) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const clipped = useIsTruncated(ref, children);
  const enabled = clipped || (tooltip != null && tooltip !== children);
  const [hovered, setHovered] = React.useState(false);
  if (hovered && !enabled) setHovered(false);
  const { nested, focused, setFocused } = useOwnerFocus(ref, enabled);
  return (
    <Tooltip
      open={enabled && (hovered || focused)}
      onOpenChange={(next) => {
        // Radix reports no close for a label that never opened, so a rest on one that fits is not remembered.
        setHovered(next && enabled);
        if (!next) setFocused(false);
      }}
      delayDuration={tooltipDelay}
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
