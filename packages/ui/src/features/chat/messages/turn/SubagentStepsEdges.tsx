/** The controls above and below a saved sub-agent's steps: loading, Retry, and paging to dropped pages. */
import type { RefObject } from 'react';
import { Button } from '@/components/ui/button';
import type { SubagentHistoryEntry as Entry } from './subagent-history-store';

/**
 * The loading line is as tall as the button it replaces (`h-8`, the small ghost button), so pressing
 * "Earlier messages" or "Later messages" does not move the steps under the reader: the browser does
 * not anchor a change inside the block it anchors on.
 */
function Loading() {
  return (
    <span role="status" className="flex h-8 items-center">
      Loading sub-agent history…
    </span>
  );
}

const isIdle = (entry: Entry | undefined) => entry !== undefined && !entry.loading && !entry.error;

/** Above the steps: loading, a failed load with Retry, or the way to earlier pages. */
export function TopEdge({
  edgeRef,
  entry,
  toolCallId,
  canRetry,
  onRetry,
  onOlder,
}: {
  edgeRef: RefObject<HTMLDivElement | null>;
  entry: Entry | undefined;
  toolCallId: string;
  canRetry: boolean;
  onRetry: () => void;
  onOlder: () => void;
}) {
  const loadingNewer = entry?.loading === true && entry.side === 'newer';
  return (
    <div ref={edgeRef} className="text-xs text-muted-foreground">
      {entry?.loading && !loadingNewer && <Loading />}
      {(!entry || entry.error) && (
        <div role="alert">
          Could not load sub-agent history.
          {canRetry && (
            <Button data-testid={`chat-agent-history-retry-${toolCallId}`} variant="ghost" size="sm" onClick={onRetry}>
              Retry
            </Button>
          )}
        </div>
      )}
      {isIdle(entry) && entry?.before && (
        <Button data-testid={`chat-agent-earlier-${toolCallId}`} variant="ghost" size="sm" onClick={onOlder}>
          Earlier messages
        </Button>
      )}
    </div>
  );
}

/** The newest pages were dropped while the reader paged up: they load again from here. */
export function BottomEdge({
  edgeRef,
  entry,
  toolCallId,
  onNewer,
}: {
  edgeRef: RefObject<HTMLDivElement | null>;
  entry: Entry | undefined;
  toolCallId: string;
  onNewer: () => void;
}) {
  return (
    <div ref={edgeRef} className="text-xs text-muted-foreground">
      {entry?.loading === true && entry.side === 'newer' && <Loading />}
      {isIdle(entry) && entry?.later && (
        <Button data-testid={`chat-agent-later-${toolCallId}`} variant="ghost" size="sm" onClick={onNewer}>
          Later messages
        </Button>
      )}
    </div>
  );
}
