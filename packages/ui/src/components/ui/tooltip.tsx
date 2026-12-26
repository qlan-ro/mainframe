import * as React from 'react';
import { flushSync } from 'react-dom';
import { Tooltip as TooltipPrimitive } from 'radix-ui';

import { cn } from '@/lib/utils';

import { HoverDelayGroup, useHoverDelay } from './hover-delay';

type ProviderProps = React.ComponentProps<typeof TooltipPrimitive.Provider>;
const PrepareDelay = React.createContext<(() => void) | undefined>(undefined);
const Defaults = React.createContext<Omit<ProviderProps, 'children'>>({ delayDuration: 500 });

function TooltipProvider({ delayDuration = 500, skipDelayDuration = 300, children, ...props }: ProviderProps) {
  return (
    <HoverDelayGroup skip={skipDelayDuration}>
      <Defaults.Provider value={{ delayDuration, skipDelayDuration, ...props }}>{children}</Defaults.Provider>
    </HoverDelayGroup>
  );
}

function Tooltip(props: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  const defaults = React.useContext(Defaults);
  const { instant: isInstant, onOpenChange } = useHoverDelay(props);
  const [instant, setInstant] = React.useState(false);
  const prepare = () => {
    const next = isInstant?.() ?? false;
    // Radix starts its timer on pointermove in the bubble phase. Only this trigger needs the new delay.
    if (next !== instant) flushSync(() => setInstant(next));
  };
  // A shared Radix pointer grace area can block the next trigger as the pointer crosses rows.
  return (
    <PrepareDelay.Provider value={prepare}>
      <TooltipPrimitive.Provider {...defaults}>
        <TooltipPrimitive.Root
          data-slot="tooltip"
          {...props}
          delayDuration={instant ? 0 : props.delayDuration}
          onOpenChange={onOpenChange}
        />
      </TooltipPrimitive.Provider>
    </PrepareDelay.Provider>
  );
}

function TooltipTrigger({ onPointerMoveCapture, ...props }: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  const prepare = React.useContext(PrepareDelay);
  return (
    <TooltipPrimitive.Trigger
      data-slot="tooltip-trigger"
      {...props}
      onPointerMoveCapture={(event) => {
        onPointerMoveCapture?.(event);
        prepare?.();
      }}
    />
  );
}

function TooltipContent({
  className,
  sideOffset = 0,
  container,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content> &
  Pick<React.ComponentProps<typeof TooltipPrimitive.Portal>, 'container'>) {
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
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
}

export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger };
