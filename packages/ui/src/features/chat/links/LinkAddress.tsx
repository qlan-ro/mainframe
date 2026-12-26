import { useRef, useState, type FocusEvent, type ReactElement, type RefObject } from 'react';
import { Tooltip, TooltipContent } from '@/components/ui/tooltip';
import { useCopyHref } from '../parts/link-menu-actions';

interface LinkAddressProps {
  /** Where the link goes: a URL, or a file's full path. */
  address: string;
  children: (props: {
    anchorRef: RefObject<HTMLAnchorElement | null>;
    onBlur: (event: FocusEvent) => void;
  }) => ReactElement;
}

/** A link's address in a tooltip, with a button that copies it. */
export function LinkAddress({ address, children }: LinkAddressProps) {
  const { copied, copy } = useCopyHref(address);
  const [tipOpen, setTipOpen] = useState(false);
  const [place, setPlace] = useState<HTMLElement | null>(null);
  const link = useRef<HTMLAnchorElement>(null);
  return (
    <Tooltip open={tipOpen} onOpenChange={setTipOpen}>
      {children({
        anchorRef: link,
        onBlur: (event) => {
          if (place?.contains(event.relatedTarget)) event.preventDefault();
        },
      })}
      <span ref={setPlace} />
      <TooltipContent
        container={place}
        data-chat-link-tooltip
        className="max-w-sm flex-col items-start gap-0.5 font-sans font-normal break-all not-italic select-none"
        onEscapeKeyDown={() => {
          if (place?.contains(document.activeElement)) link.current?.focus();
        }}
      >
        <div className="flex w-full items-center gap-2">
          <span className="min-w-0 whitespace-normal wrap-anywhere">{address}</span>
          <button
            type="button"
            data-testid="chat-link-copy-url"
            onBlur={(event) => event.relatedTarget !== link.current && setTipOpen(false)}
            onClick={(event) => void copy(event)}
            className="shrink-0 rounded-sm bg-accent px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:focus-line"
          >
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </TooltipContent>
    </Tooltip>
  );
}
