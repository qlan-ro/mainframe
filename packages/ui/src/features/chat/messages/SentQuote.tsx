import { useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { extractText } from '../parts/extract-text';

export function SentQuote({ children }: { children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const summary = extractText(children).replace(/\s+/g, ' ').trim();
  return (
    <blockquote className="my-1 min-w-0 border-s-2 border-input ps-2 text-muted-foreground">
      <button
        type="button"
        className="flex w-full min-w-0 items-center gap-1 rounded-sm text-left text-xs focus-visible:focus-line"
        data-testid="chat-sent-quote"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ChevronRight className={open ? 'size-3 shrink-0 rotate-90' : 'size-3 shrink-0'} />
        <span className="min-w-0 overflow-hidden whitespace-nowrap mask-r-from-90%">
          {open ? 'Hide quote' : summary || 'Show quote'}
        </span>
      </button>
      {open && children}
    </blockquote>
  );
}
