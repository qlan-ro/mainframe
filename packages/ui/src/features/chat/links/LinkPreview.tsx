import { useEffect, useId, useRef, useState, type ReactElement } from 'react';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';

interface LinkPreviewProps {
  label: string;
  children: ReactElement;
  preview: string;
}

function usePreviewInteraction() {
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pointerInside = useRef(false);
  useEffect(() => () => clearTimeout(timer.current), []);
  function changeOpen(next: boolean) {
    clearTimeout(timer.current);
    setOpen(next);
    if (!next) pointerInside.current = false;
  }
  function schedule(next: boolean) {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => changeOpen(next), next ? 250 : 100);
  }
  const pointerHandlers = {
    onPointerEnter(event: React.PointerEvent) {
      event.preventDefault();
      if (event.pointerType === 'touch') return;
      pointerInside.current = true;
      if (open) clearTimeout(timer.current);
      else schedule(true);
    },
    onPointerLeave(event: React.PointerEvent) {
      event.preventDefault();
      if (event.pointerType === 'touch') return;
      pointerInside.current = false;
      clearTimeout(timer.current);
      if (!focused) schedule(false);
    },
  };
  function focus() {
    setFocused(true);
    changeOpen(true);
  }
  function blur() {
    setFocused(false);
    if (!pointerInside.current) schedule(false);
  }
  return { open, changeOpen, pointerHandlers, focus, blur };
}

export function LinkPreview({ label, preview, children }: LinkPreviewProps) {
  const id = useId();
  const { open, changeOpen, pointerHandlers, focus, blur } = usePreviewInteraction();
  return (
    <HoverCard open={open} onOpenChange={changeOpen}>
      <HoverCardTrigger
        asChild
        {...pointerHandlers}
        aria-describedby={id}
        onFocus={(event) => {
          event.preventDefault();
          focus();
        }}
        onBlur={(event) => {
          event.preventDefault();
          blur();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            if (open) event.stopPropagation();
            changeOpen(false);
          }
        }}
      >
        {children}
      </HoverCardTrigger>
      <span id={id} className="sr-only">
        {preview}
      </span>
      <HoverCardContent
        {...pointerHandlers}
        align="start"
        className="w-max max-w-[min(24rem,calc(100vw-2rem))] p-3 text-xs"
      >
        {open && (
          <div role="tooltip" aria-label={label} className="space-y-1 break-words">
            <div className="font-medium">{label}</div>
            {preview}
          </div>
        )}
      </HoverCardContent>
    </HoverCard>
  );
}
