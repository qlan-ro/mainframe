/** The controls above and below a saved sub-agent's steps: loading, Retry, and paging to dropped pages. */
import { FieldMessage } from '@/components/ui/field-feedback';
import { StateRow } from '@/features/shared/StateRow';
import type { RefObject } from 'react';
import { Button } from '@/components/ui/button';
import type { SubagentHistoryEntry as Entry } from './subagent-history-store';

/**
 * The loading line is as tall as the button it replaces (`h-8`, the small ghost button), so pressing
 * "Earlier messages" or "Later messages" does not move the steps under the reader: the browser does
 * not anchor a change inside the block it anchors on.
 */
function Loading(retry: { onRetry: () => void; testId: string } | { onRetry: null }) {
  return (
    <div className="flex h-8 items-center">
      <StateRow state="loading" message="Loading the sub-agent’s steps…" {...retry} />
    </div>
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
  const testId = `chat-agent-history-retry-${toolCallId}`;
  const loadingNewer = entry?.loading === true && entry.side === 'newer';
  return (
    <div ref={edgeRef} className="text-xs text-muted-foreground">
      {entry?.loading && !loadingNewer && <Loading {...(canRetry ? { onRetry, testId } : { onRetry: null })} />}
      {(!entry || entry.error) &&
        (canRetry ? (
          <StateRow
            state="failed"
            message="Couldn’t load the sub-agent’s steps"
            reason="The worker didn’t send them"
            onRetry={onRetry}
            testId={testId}
          />
        ) : (
          <FieldMessage error="Couldn’t load the sub-agent’s steps" />
        ))}
      {isIdle(entry) && entry?.before && (
        <Button data-testid={`chat-agent-earlier-${toolCallId}`} variant="ghost" onClick={onOlder}>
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
  onRetry,
  onNewer,
}: {
  edgeRef: RefObject<HTMLDivElement | null>;
  entry: Entry | undefined;
  toolCallId: string;
  onRetry: () => void;
  onNewer: () => void;
}) {
  return (
    <div ref={edgeRef} className="text-xs text-muted-foreground">
      {entry?.loading === true && entry.side === 'newer' && (
        <Loading onRetry={onRetry} testId={`chat-agent-history-retry-${toolCallId}`} />
      )}
      {isIdle(entry) && entry?.later && (
        <Button data-testid={`chat-agent-later-${toolCallId}`} variant="ghost" onClick={onNewer}>
          Later messages
        </Button>
      )}
    </div>
  );
}
