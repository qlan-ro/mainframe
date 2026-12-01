import { useId, useState, type ReactElement, type ReactNode } from 'react';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';

interface LinkPreviewProps {
  label: string;
  children: ReactElement;
  preview: ReactNode | ((trigger: HTMLElement) => ReactNode);
}

export function LinkPreview({ label, preview, children }: LinkPreviewProps) {
  const id = useId();
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <HoverCard open={open} onOpenChange={setOpen} openDelay={250} closeDelay={100}>
      <HoverCardTrigger
        asChild
        ref={setTrigger}
        aria-describedby={open ? id : undefined}
        onFocus={(event) => {
          event.preventDefault();
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (open && event.key === 'Escape') {
            event.stopPropagation();
            setOpen(false);
          }
        }}
      >
        {children}
      </HoverCardTrigger>
      <HoverCardContent align="start" className="w-max max-w-[min(24rem,calc(100vw-2rem))] p-3 text-xs">
        {open && trigger && (
          <div id={id} role="tooltip" aria-label={label} className="space-y-1 break-words">
            <div className="font-medium">{label}</div>
            {typeof preview === 'function' ? preview(trigger) : preview}
          </div>
        )}
      </HoverCardContent>
    </HoverCard>
  );
}
