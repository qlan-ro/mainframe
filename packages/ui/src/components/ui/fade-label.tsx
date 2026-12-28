import * as React from 'react';
import { useComposedRefs } from 'radix-ui/internal';
import { Tooltip, TooltipTrigger, TooltipContent } from './tooltip';
import { HintReasonContext } from './button-reason';
import { useIsTruncated } from '@/lib/ui/use-is-truncated';
import { cn } from '@/lib/utils';

interface FadeLabelProps extends React.ComponentProps<'span'> {
  tooltipSide?: React.ComponentProps<typeof TooltipContent>['side'];
  /** `null` opens no label: the full name shows in a card that the row opens itself. */
  tooltip?: React.ReactNode;
  contentClassName?: string;
  disableHoverableContent?: boolean;
  /** Keeps the end of the text and fades its start: for a path, whose last folder says the most. */
  fadeStart?: boolean;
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

const LIST_KEYS = ['ArrowUp', 'ArrowDown', 'Home', 'End'];

/** In a cmdk list the search field keeps the focus, so a row has it while the keys highlight it. The pointer highlights
 *  too, and opens nothing. A row opens its first cut-off label only. */
function watchHighlight(
  row: HTMLElement,
  list: HTMLElement,
  label: HTMLElement,
  setFocused: (focused: boolean) => void,
  { signal }: AbortController,
) {
  let byKey = false;
  const update = () =>
    setFocused(byKey && row.dataset.selected === 'true' && row.querySelector('[data-truncated]') === label);
  const onKey = (event: KeyboardEvent) => {
    byKey = LIST_KEYS.includes(event.key) || (event.ctrlKey && 'njpk'.includes(event.key));
    update();
  };
  list.addEventListener('keydown', onKey, { signal });
  list.addEventListener('pointermove', () => (byKey = false), { signal });
  const highlight = new MutationObserver(update);
  highlight.observe(row, { attributeFilter: ['data-selected'] });
  signal.addEventListener('abort', () => highlight.disconnect());
}

/** Whether the control around the label has the keyboard focus. A press focuses it too, and opens nothing. */
function useOwnerFocus(ref: React.RefObject<HTMLSpanElement | null>, enabled: boolean) {
  const [nested, setNested] = React.useState(false);
  const [focused, setFocused] = React.useState(false);
  React.useLayoutEffect(() => {
    // Most labels fit, and one that opens nothing needs neither the search nor the second render.
    if (!enabled) return;
    const owner = ref.current?.parentElement?.closest<HTMLElement>(OWNER);
    setNested(!!owner);
    if (!owner) return;
    const listening = new AbortController();
    let pressed = false;
    owner.addEventListener('pointerdown', () => (pressed = true), listening);
    // A native drag ends the press with a cancel.
    for (const end of ['pointerup', 'pointercancel'])
      document.addEventListener(end, () => (pressed = false), listening);
    owner.addEventListener('focus', () => setFocused(!pressed), listening);
    owner.addEventListener('blur', () => setFocused(false), listening);
    const list = owner.matches('[cmdk-item]') && owner.closest<HTMLElement>('[cmdk-root]');
    if (list) watchHighlight(owner, list, ref.current!, setFocused, listening);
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
  tooltipSide = 'bottom',
  tooltip,
  contentClassName,
  disableHoverableContent,
  fadeStart = false,
  ref: outerRef,
  ...props
}: FadeLabelProps) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const attach = useComposedRefs(outerRef, ref);
  const clipped = useIsTruncated(ref, children);
  const enabled = tooltip !== null && (clipped || (tooltip !== undefined && tooltip !== children));
  const addCutName = React.use(HintReasonContext)?.addCutName;
  React.useLayoutEffect(() => {
    if (clipped && ref.current) return addCutName?.(ref.current);
  }, [addCutName, clipped]);
  const [hovered, setHovered] = React.useState(false);
  if (hovered && !enabled) setHovered(false);
  const { nested, focused, setFocused } = useOwnerFocus(ref, enabled);
  return (
    <Tooltip
      open={enabled && !addCutName && (hovered || focused)}
      onOpenChange={(next) => {
        // Radix reports no close for a label that never opened, so a rest on one that fits is not remembered.
        setHovered(next && enabled);
        if (!next) setFocused(false);
      }}
      disableHoverableContent={disableHoverableContent}
    >
      <TooltipTrigger asChild>
        <span
          ref={attach}
          data-slot="fade-label"
          data-truncated={clipped || undefined}
          tabIndex={enabled && !nested ? 0 : undefined}
          className={cn(
            'block min-w-0 overflow-hidden whitespace-nowrap focus-visible:focus-line-inset',
            clipped && (fadeStart ? 'truncate-fade-start' : 'truncate-fade'),
            fadeStart && 'text-left',
            className,
          )}
          dir={fadeStart ? 'rtl' : undefined}
          {...props}
        >
          {fadeStart ? <bdi dir="ltr">{children}</bdi> : children}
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
