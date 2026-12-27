import * as React from 'react';
import { flushSync } from 'react-dom';
import { Tooltip as TooltipPrimitive } from 'radix-ui';
import { useHoverDelay } from './hover-delay';

/**
 * A chat holds hundreds of tooltips and a person opens a few, and Radix mounts about fifteen components for each.
 * So the trigger is drawn plain, and Radix's tooltip mounts beside it when it is first pointed at, pressed or focused.
 * `StandIn` is Radix's trigger from then on: it draws nothing and hands its handlers to the real one, which is never
 * wrapped anew, so it keeps its element and its focus. The events that came before the mount are played back to it.
 */
type HandlerName =
  'onPointerMoveCapture' | 'onPointerMove' | 'onPointerLeave' | 'onPointerDown' | 'onFocus' | 'onBlur' | 'onClick';
type Handlers = { [Name in HandlerName]?: (event: never) => void };
type RootProps = Omit<React.ComponentProps<typeof TooltipPrimitive.Root>, 'children'>;
export type TooltipDefaults = Omit<React.ComponentProps<typeof TooltipPrimitive.Provider>, 'children'>;

interface Lazy {
  attach: (element: HTMLButtonElement | null) => void;
  send: (name: HandlerName, event: React.SyntheticEvent) => void;
  state: string;
  described: string | undefined;
  /** What Radix's tooltip mounts with, once reached. */
  body: { root: RootProps; defaults: TooltipDefaults; trigger: React.ReactElement } | null;
}

export const LazyTooltip = React.createContext<Lazy | null>(null);

const CLOSES: ReadonlySet<HandlerName> = new Set(['onPointerLeave', 'onBlur', 'onClick']);
const isTouchMove = (name: HandlerName, event: React.SyntheticEvent) =>
  name === 'onPointerMove' && (event as React.PointerEvent).pointerType === 'touch';

interface Link {
  element: HTMLButtonElement | null;
  handlers: Handlers | null;
  /** What reached the trigger since it was last left. */
  events: [HandlerName, React.SyntheticEvent][];
}

export function useLazyTooltip(props: RootProps, defaults: TooltipDefaults): Lazy {
  const { instant: isInstant, onOpenChange } = useHoverDelay(props);
  const [reached, setReached] = React.useState(false);
  const [instant, setInstant] = React.useState(false);
  const [state, setState] = React.useState('closed');
  const [described, setDescribed] = React.useState<string>();
  const link = React.useRef<Link>({ element: null, handlers: null, events: [] });
  if (!reached && (props.open || props.defaultOpen)) setReached(true);

  const attach = React.useCallback((element: HTMLButtonElement | null) => {
    link.current.element = element;
  }, []);
  const send = (name: HandlerName, event: React.SyntheticEvent) => {
    const { handlers, events } = link.current;
    if (CLOSES.has(name)) link.current.events = [];
    if (name === 'onPointerMoveCapture') {
      const next = isInstant?.() ?? false;
      // Radix starts its timer on pointermove in the bubble phase. Only this trigger needs the new delay.
      if (next !== instant) flushSync(() => setInstant(next));
    } else if (handlers) handlers[name]?.(event as never);
    else if (!CLOSES.has(name) && !isTouchMove(name, event)) {
      events.push([name, event]);
      setReached(true);
    }
  };
  const trigger = <StandIn link={link} setState={setState} setDescribed={setDescribed} />;
  const root = { ...props, delayDuration: instant ? 0 : props.delayDuration, onOpenChange };
  return { attach, send, state, described, body: reached ? { root, defaults, trigger } : null };
}

interface StandInProps extends Handlers {
  link: React.RefObject<Link>;
  setState: (state: string) => void;
  setDescribed: (id: string | undefined) => void;
  'data-state'?: string;
  'aria-describedby'?: string;
  ref?: React.Ref<HTMLButtonElement | null>;
}

function StandIn({ link, setState, setDescribed, ref, ...props }: StandInProps) {
  const { 'data-state': state = 'closed', 'aria-describedby': described, ...handlers } = props;
  React.useImperativeHandle<HTMLButtonElement | null, HTMLButtonElement | null>(ref, () => link.current.element);
  React.useLayoutEffect(() => {
    link.current.handlers = handlers;
    setState(state);
    setDescribed(described);
  });
  React.useLayoutEffect(() => {
    const current = link.current;
    for (const [name, event] of current.events) current.handlers?.[name]?.(event as never);
    return () => {
      // StrictMode mounts twice, and Radix drops its timer in between: leave, so that the events count again.
      for (const [, event] of current.events) current.handlers?.onPointerLeave?.(event as never);
      current.handlers = null;
    };
  }, [link]);
  return null;
}

export function TooltipBody({ children }: { children: React.ReactNode }) {
  const body = React.use(LazyTooltip)?.body;
  if (!body) return null;
  // A shared Radix pointer grace area can block the next trigger as the pointer crosses rows.
  return (
    <TooltipPrimitive.Provider {...body.defaults}>
      <TooltipPrimitive.Root {...body.root}>
        <TooltipPrimitive.Trigger asChild>{body.trigger}</TooltipPrimitive.Trigger>
        {children}
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}
