import { createContext, useId, useState, type ReactElement, type ReactNode } from 'react';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';

export const PreviewDescription = createContext<((text: string) => void) | null>(null);

interface LinkPreviewProps {
  label: string;
  children: ReactElement;
  preview: ReactNode | ((trigger: HTMLElement) => ReactNode);
}

export function LinkPreview({ label, preview, children }: LinkPreviewProps) {
  const id = useId();
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const [description, setDescription] = useState('');
  const [focused, setFocused] = useState(false);
  const content = typeof preview === 'function' ? (trigger ? preview(trigger) : null) : preview;
  const immediate = typeof content === 'string';
  function changeOpen(next: boolean) {
    setOpen(next);
    if (!next) setDescription('');
  }
  return (
    <HoverCard open={open} onOpenChange={changeOpen} openDelay={250} closeDelay={100}>
      <HoverCardTrigger
        asChild
        ref={setTrigger}
        aria-describedby={id}
        onFocus={(event) => {
          event.preventDefault();
          setFocused(true);
          setOpen(true);
        }}
        onBlur={() => setFocused(false)}
        onKeyDown={(event) => {
          if (open && event.key === 'Escape') {
            event.stopPropagation();
            changeOpen(false);
          }
        }}
      >
        {children}
      </HoverCardTrigger>
      <span id={id} className="sr-only" aria-live={focused && !immediate ? 'polite' : undefined} aria-atomic="true">
        {immediate ? content : open ? description : ''}
      </span>
      <HoverCardContent align="start" className="w-max max-w-[min(24rem,calc(100vw-2rem))] p-3 text-xs">
        {open && trigger && (
          <div role="tooltip" aria-label={label} className="space-y-1 break-words">
            <div className="font-medium">{label}</div>
            <PreviewDescription.Provider value={setDescription}>{content}</PreviewDescription.Provider>
          </div>
        )}
      </HoverCardContent>
    </HoverCard>
  );
}
