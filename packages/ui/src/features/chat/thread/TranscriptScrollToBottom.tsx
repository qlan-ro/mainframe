import { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDownIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { focusRequestIn } from '@/features/session-panel/activity-source';
import { cn } from '@/lib/utils';
import { useWaitingOutOfView } from '../messages/bot/waiting-card';

/**
 * The scroll-to-bottom button, rendered through a portal into `host`, a sibling
 * of the viewport out of reach of its edge-fade mask. `bottom` clears the
 * measured footer.
 *
 * It reads the bottom pin, not assistant-ui's `ThreadPrimitive.ScrollToBottom`:
 * the pin is the one definition of "at the bottom" (`bottom-pin.ts`), so the
 * button shows exactly when the transcript is not following, and a click
 * re-pins rather than planting assistant-ui's own scroll intent.
 *
 * While a bot's request waits out of view, it says so and leads to the card.
 */
export function TranscriptScrollToBottom({
  host,
  footerHeight,
  isPinned,
  subscribePinned,
  onPin,
}: {
  host: HTMLElement | null;
  footerHeight: number;
  isPinned: () => boolean;
  subscribePinned: (listener: () => void) => () => void;
  onPin: () => void;
}) {
  const pinned = useSyncExternalStore(subscribePinned, isPinned, isPinned);
  const waiting = useWaitingOutOfView(footerHeight);
  if (!host) return null;
  /** A jump window has no tail: `onPin` brings it back first, a render later. */
  function showWaiting() {
    onPin();
    requestAnimationFrame(() => focusRequestIn(waiting ?? undefined));
  }
  return createPortal(
    <Button
      type="button"
      data-testid="chat-scroll-to-bottom"
      data-preview-overlay
      aria-label={waiting ? undefined : 'Scroll to bottom'}
      variant="outline"
      size={waiting ? 'sm' : 'icon'}
      disabled={pinned && !waiting}
      onClick={waiting ? showWaiting : onPin}
      style={{ bottom: `calc(${footerHeight}px + 0.5rem)` }}
      className={cn(
        'pointer-events-auto absolute left-1/2 z-10 -translate-x-1/2 rounded-full shadow-md disabled:invisible',
        !waiting && 'text-muted-foreground',
      )}
    >
      {waiting && (
        <>
          <span aria-hidden className="size-1.5 rounded-full bg-warning-dot" />
          Waiting for you
        </>
      )}
      <ArrowDownIcon />
    </Button>,
    host,
  );
}
