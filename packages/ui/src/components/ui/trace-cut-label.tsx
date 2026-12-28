import * as React from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip';

const REST_MS = 500;

/**
 * The full text of a trace row whose title is cut off. A long chat has hundreds of rows, so a row measures nothing and
 * holds no tooltip until someone points at it or tabs to it.
 */
export function useCutLabel(name?: string) {
  const [text, setText] = React.useState<string>();
  const timer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  React.useEffect(() => () => clearTimeout(timer.current), []);

  function show(row: HTMLElement) {
    const title = row.querySelector('[data-slot=trace-title]');
    if (title && title.scrollWidth > title.clientWidth) setText(name ?? title.textContent ?? undefined);
  }
  function hide() {
    clearTimeout(timer.current);
    setText(undefined);
  }
  const handlers = {
    onPointerEnter: ({ currentTarget, pointerType }: React.PointerEvent<HTMLElement>) => {
      if (pointerType === 'touch') return;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => show(currentTarget), REST_MS);
    },
    onPointerLeave: hide,
    onPointerDown: hide,
    onFocus: ({ currentTarget }: React.FocusEvent<HTMLElement>) => {
      if (currentTarget.matches(':focus-visible')) show(currentTarget);
    },
    onBlur: hide,
  };
  const label = text && (
    <Tooltip open onOpenChange={(open) => !open && hide()}>
      <TooltipTrigger asChild>
        <span aria-hidden className="pointer-events-none absolute inset-0" />
      </TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-[min(60ch,80vw)] [overflow-wrap:anywhere]">
        {text}
      </TooltipContent>
    </Tooltip>
  );
  return { handlers, label };
}
