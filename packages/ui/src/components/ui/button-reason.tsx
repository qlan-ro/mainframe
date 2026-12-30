import * as React from 'react';
import { useComposedRefs } from 'radix-ui/internal';
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip';

/** Lets a `Hint` say what its control would say on its own, so one control never opens two tooltips. */
export const HintReasonContext = React.createContext<{
  setReason: (reason?: string) => void;
  show: () => void;
  /** Hands over the name in the control that is cut off. Returns how to take it back. */
  addCutName: (label: HTMLElement) => () => void;
} | null>(null);

const EVENTS = {
  onPointerMoveCapture: 'pointermove',
  onPointerMove: 'pointermove',
  onPointerLeave: 'pointerleave',
  onPointerDown: 'pointerdown',
  onFocus: 'focus',
  onBlur: 'blur',
} as const;

type Handlers = { [Name in keyof typeof EVENTS]?: (event: Event) => void };

/** Stands in for the button as the tooltip's trigger, so a reason comes and goes without remounting the button. */
export function ButtonTrigger({
  button,
  ref,
  ...handlers
}: Handlers & { button: React.RefObject<HTMLButtonElement | null>; ref?: React.Ref<HTMLButtonElement | null> }) {
  const latest = React.useRef<Handlers>(handlers);
  React.useLayoutEffect(() => {
    latest.current = handlers;
  });
  React.useImperativeHandle<HTMLButtonElement | null, HTMLButtonElement | null>(ref, () => button.current, [button]);
  React.useLayoutEffect(() => {
    const listening = new AbortController();
    for (const name of Object.keys(EVENTS) as (keyof typeof EVENTS)[])
      button.current?.addEventListener(EVENTS[name], (event) => latest.current[name]?.(event), listening);
    return () => listening.abort();
  }, [button]);
  return null;
}

interface ReasonProps {
  reason?: string;
  side?: 'top' | 'bottom';
  /** The button is the trigger of a tooltip around it. */
  hinted: boolean;
  description?: string;
  ref?: React.Ref<HTMLButtonElement>;
}

export function useButtonReason({ side, reason, hinted, description, ref }: ReasonProps) {
  const context = React.use(HintReasonContext);
  const hint = hinted ? context : null;
  const id = React.useId();
  const button = React.useRef<HTMLButtonElement>(null);
  const attach = useComposedRefs(ref, button);
  const [open, setOpen] = React.useState(false);
  if (open && !reason) setOpen(false);
  React.useLayoutEffect(() => {
    if (!hint || !reason) return;
    hint.setReason(reason);
    return () => hint.setReason(undefined);
  }, [hint, reason]);
  const explanation = reason && (
    <>
      <span id={id} hidden>
        {reason}
      </span>
      {!hint && (
        <Tooltip open={open} onOpenChange={setOpen}>
          <TooltipTrigger asChild>
            <ButtonTrigger button={button} />
          </TooltipTrigger>
          <TooltipContent side={side} sideOffset={6}>
            {reason}
          </TooltipContent>
        </Tooltip>
      )}
    </>
  );
  // While a hint is open, `description` is the hint, which then repeats the reason.
  const describedBy = reason ? [!hint && description, id].filter(Boolean).join(' ') : description;
  return { attach, explanation, describedBy, show: hint ? hint.show : () => setOpen(true) };
}
