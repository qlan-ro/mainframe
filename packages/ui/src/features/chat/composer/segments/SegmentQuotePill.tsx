/**
 * SegmentQuotePill — the quote block on a committed segment or the pending
 * live segment (spec §2.2, C14): a 2 px rule, the quote on one line with the
 * whole of it in the tooltip, and where it is from. Plain-prop driven: the
 * native quote compound (`ComposerPrimitive.Quote/QuoteText/QuoteDismiss`)
 * renders the single `composer.quote` cell, and nothing writes that cell
 * anymore — the multi-quote segment model replaced it.
 */
import { FadeLabel } from '@/components/ui/fade-label';
import { XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { ComposerHint } from '../composer-card-context';

export function SegmentQuotePill({
  segmentId,
  quote,
  source,
  onDismiss,
}: {
  segmentId: string;
  quote: string;
  source?: string;
  onDismiss: () => void;
}) {
  return (
    <div
      data-testid="composer-quote-preview"
      data-segment-id={segmentId}
      className="group/quote relative flex items-start gap-2 py-0.5 pr-0.5 pl-3 before:absolute before:inset-y-[3px] before:left-0 before:w-0.5 before:rounded-full before:bg-hairline-strong"
    >
      <span className="flex min-w-0 flex-1 flex-col text-muted-foreground">
        <Popover>
          <ComposerHint
            label={
              <span className="block max-h-[40vh] overflow-y-auto wrap-anywhere whitespace-pre-wrap">{quote}</span>
            }
          >
            <PopoverTrigger asChild>
              <button
                type="button"
                data-testid="composer-quote-text"
                className="block truncate text-left text-control/[19px] focus-visible:focus-line"
              >
                {quote}
              </button>
            </PopoverTrigger>
          </ComposerHint>
          <PopoverContent className="max-h-[40vh] overflow-auto wrap-anywhere whitespace-pre-wrap">
            {quote}
          </PopoverContent>
        </Popover>
        {source && <FadeLabel className="mt-px text-caption/[19px]">{source}</FadeLabel>}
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
