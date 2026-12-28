/**
 * SegmentQuotePill — the quote block on a committed segment or the pending
 * live segment (spec §2.2, C14): a 2 px rule, the quote on one line with the
 * whole of it in the tooltip, and where it is from at its right. Plain-prop driven: the
 * native quote compound (`ComposerPrimitive.Quote/QuoteText/QuoteDismiss`)
 * renders the single `composer.quote` cell, and nothing writes that cell
 * anymore — the multi-quote segment model replaced it.
 */
import { FadeLabel } from '@/components/ui/fade-label';
import { findMainChat } from '@/features/side-chat/main-chat-quote';
import { plainReply } from '../../messages/plain-reply';
import { XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';

export function SegmentQuotePill({
  segmentId,
  quote,
  source,
  markdown,
  onDismiss,
}: {
  segmentId: string;
  quote: string;
  source?: string;
  markdown?: boolean;
  onDismiss: () => void;
}) {
  const shown = (markdown && plainReply(quote)) || quote;
  return (
    <div
      data-testid="composer-quote-preview"
      data-segment-id={segmentId}
      className="group/quote relative flex items-start gap-2 py-0.5 pr-0.5 pl-3 before:absolute before:inset-y-[3px] before:left-0 before:w-0.5 before:rounded-full before:bg-hairline-strong"
    >
      <span className="flex min-w-0 flex-1 items-baseline justify-between gap-3 text-muted-foreground">
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              data-testid="composer-quote-text"
              className="block min-w-0 text-left text-control/[19px] focus-visible:focus-line"
            >
              <FadeLabel contentClassName="max-h-[40vh] overflow-y-auto whitespace-pre-wrap">
                {findMainChat(quote)?.title ?? shown}
              </FadeLabel>
            </button>
          </PopoverTrigger>
          <PopoverContent className="max-h-[40vh] overflow-auto wrap-anywhere whitespace-pre-wrap">
            {shown}
          </PopoverContent>
        </Popover>
        {source && <FadeLabel className="max-w-1/2 shrink-0 text-caption/[19px]">{source}</FadeLabel>}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        data-testid="composer-quote-dismiss"
        data-segment-id={segmentId}
        aria-label="Remove this quote"
        onClick={onDismiss}
        className="opacity-0 group-hover/quote:opacity-100 group-focus-within/quote:opacity-100 -mt-px size-5.5 shrink-0 rounded-sm text-muted-foreground hover:bg-sidebar-accent"
      >
        <XIcon />
      </Button>
    </div>
  );
}
