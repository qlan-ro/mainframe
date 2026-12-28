import * as React from 'react';
import { useComposedRefs } from 'radix-ui/internal';
import { Slot, Tooltip as TooltipPrimitive } from 'radix-ui';

import { ClosesWithChat } from '@/lib/ui/put-away';
import { cn } from '@/lib/utils';

import { HoverDelayGroup } from './hover-delay';
import { LazyTooltip, TooltipBody, useLazyTooltip, type TooltipDefaults } from './lazy-tooltip';

type ProviderProps = React.ComponentProps<typeof TooltipPrimitive.Provider>;
const Defaults = React.createContext<TooltipDefaults>({ delayDuration: 500 });

function TooltipProvider({ delayDuration = 500, skipDelayDuration = 300, children, ...props }: ProviderProps) {
  return (
    <HoverDelayGroup skip={skipDelayDuration}>
      <Defaults.Provider value={{ delayDuration, skipDelayDuration, ...props }}>{children}</Defaults.Provider>
    </HoverDelayGroup>
  );
}

function Tooltip({ children, ...props }: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  const lazy = useLazyTooltip(props, React.useContext(Defaults));
  return <LazyTooltip.Provider value={lazy}>{children}</LazyTooltip.Provider>;
}

type TriggerProps = React.ComponentProps<typeof TooltipPrimitive.Trigger>;

function TooltipTrigger({ asChild, ref, ...props }: TriggerProps) {
  const { attach, send, described, state } = React.use(LazyTooltip)!;
  const Comp = asChild ? Slot.Root : 'button';
  const forward =
    <E extends React.SyntheticEvent>(name: Parameters<typeof send>[0], own?: (event: E) => void) =>
    (event: E) => {
      own?.(event);
      if (!event.defaultPrevented) send(name, event);
    };
  return (
    <Comp
      data-slot="tooltip-trigger"
      data-state={state}
      {...props}
      ref={useComposedRefs(ref, attach)}
      aria-describedby={[props['aria-describedby'], described].filter(Boolean).join(' ') || undefined}
      onPointerMoveCapture={forward('onPointerMoveCapture', props.onPointerMoveCapture)}
      onPointerMove={forward('onPointerMove', props.onPointerMove)}
      onPointerLeave={forward('onPointerLeave', props.onPointerLeave)}
      onPointerDown={forward('onPointerDown', props.onPointerDown)}
      onFocus={forward('onFocus', props.onFocus)}
      onBlur={forward('onBlur', props.onBlur)}
      onClick={forward('onClick', props.onClick)}
    />
  );
}

type ContentProps = React.ComponentProps<typeof TooltipPrimitive.Content> &
  Pick<React.ComponentProps<typeof TooltipPrimitive.Portal>, 'container'>;

/** Draws nothing until its trigger is first reached. Always render it beside the trigger: it holds the tooltip itself. */
function TooltipContent(props: ContentProps) {
  return (
    <TooltipBody>
      <TooltipPopup {...props} />
    </TooltipBody>
  );
}

function TooltipPopup({ className, sideOffset = 0, container, children, ...props }: ContentProps) {
  return (
    <TooltipPrimitive.Portal container={container}>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        className={cn(
          'z-50 inline-flex w-fit max-w-[280px] origin-(--radix-tooltip-content-transform-origin) items-center gap-1.5 rounded-[7px] bg-tooltip px-[9px] py-[5px] text-meta text-tooltip-foreground shadow-tooltip has-data-[slot=kbd]:pr-1.5 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 **:data-[slot=kbd]:relative **:data-[slot=kbd]:isolate **:data-[slot=kbd]:z-50 **:data-[slot=kbd]:rounded-sm data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 data-[state=delayed-open]:zoom-in-95 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
          className,
        )}
        {...props}
      >
        {children}
        <TooltipPrimitive.Arrow className="pointer-events-none z-50 size-2.5 translate-y-[calc(-50%_-_2px)] rotate-45 rounded-[2px] bg-tooltip fill-tooltip" />
        <ClosesWithChat />
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
}

export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger };
