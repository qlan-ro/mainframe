import { StateRow } from '@/features/shared/StateRow';
import { useForkFolded } from './ForkHistory';
import { useThreadMessagesSelector } from '../view-model/message-data';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ArrowUpIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { isTouchTranscript } from '../transcript-density';
import { useChatExtras } from '../runtime/chat-extras';
import { listenForPageGesture } from './transcript-gestures';
import { useTranscriptScroll } from './transcript-scroll-context';

import { usePrependAnchor } from './use-prepend-anchor';
import { LOADING_MIN_VISIBLE_MS, useDelayedVisible } from '@/lib/use-delayed-visible';
export { HISTORY_PREPEND_EVENT } from './use-prepend-anchor';

/** One page is asked for at a time, and a lost connection ends the wait with its own Retry. */
const LOADING_EARLIER = 'Loading earlier messages…';
const BEGINNING = 'Beginning of conversation';

/** The date of the first message says it in sight. */
const HiddenBeginning = ({ children }: { children: ReactNode }) => <span className="sr-only">{children}</span>;

export function EarlierMessages() {
  const extras = useChatExtras();
  const scroll = useTranscriptScroll();
  const forkFolded = useForkFolded();
  const firstId = useThreadMessagesSelector((messages) => messages[0]?.id);
  const history = extras?.state.historyWindow;
  const anchoring = usePrependAnchor(firstId, extras?.state.chatId, history?.floorItemId);
  const loading = history?.loading === true || anchoring;
  const Beginning = isTouchTranscript() ? 'span' : HiddenBeginning;
  useOlderPageGesture(extras?.loadEarlier, history?.hasMore === true && !history.error, loading);
  if (!firstId) return null;
  if (scroll?.owned) {
    return (
      <OwnedBoundary
        key={extras?.state.chatId}
        chatId={extras?.state.chatId}
        loading={loading}
        hasMore={history?.hasMore === true}
        error={history?.error}
        load={extras?.loadEarlier}
      />
    );
  }
  const load = () => void extras?.loadEarlier?.().catch(() => undefined);
  return (
    <div
      data-testid="chat-history-boundary"
      className="flex min-h-12 flex-col items-center py-2 text-xs text-muted-foreground"
      aria-live="polite"
      aria-busy={loading}
    >
      {loading ? (
        <StateRow state="loading" message={LOADING_EARLIER} onRetry={null} />
      ) : history?.error ? (
        <StateRow
          state="failed"
          message="Couldn’t load the earlier messages"
          reason={history.error}
          onRetry={load}
          testId="chat-load-earlier-retry"
        />
      ) : history?.hasMore ? (
        <Button data-testid="chat-load-earlier" variant="ghost" onClick={load}>
          Earlier messages
        </Button>
      ) : (
        !forkFolded && <Beginning>{BEGINNING}</Beginning>
      )}
    </div>
  );
}

/**
 * The top of the plain list. Its height is the same in every state (a loading spinner, the
 * cue that more is above, the start of the chat, a failed load with Retry), so it never moves the
 * rows under the reader when it changes. While rows of the first window are still mounting above the
 * newest ones, it says nothing. A chat that never had more above takes no height: its first line is the date.
 */
function OwnedBoundary({
  chatId,
  loading,
  hasMore,
  error,
  load,
}: {
  chatId: string | undefined;
  loading: boolean;
  hasMore: boolean;
  error: string | undefined;
  load: ((target?: string) => Promise<boolean>) | undefined;
}) {
  const scroll = useTranscriptScroll();
  const forkFolded = useForkFolded();
  const tail = scroll?.tailPending;
  const rowsPending = useSyncExternalStore(
    tail?.subscribe ?? NO_SUBSCRIBE,
    tail?.get ?? NOT_PENDING,
    tail?.get ?? NOT_PENDING,
  );
  const held = useDelayedVisible(loading, { delay: 0, minVisible: LOADING_MIN_VISIBLE_MS, resetKey: chatId });
  const box = useRef<HTMLDivElement>(null);
  const retry = () => {
    // The button that was pressed goes away with the state it belongs to: keep focus in the band.
    box.current?.focus({ preventScroll: true });
    void load?.().catch(() => undefined);
  };
  const state = held ? 'loading' : error ? 'error' : hasMore ? 'more' : rowsPending ? 'pending' : 'start';
  const Beginning = isTouchTranscript() ? 'span' : HiddenBeginning;
  const [paged, setPaged] = useState(false);
  if (!paged && state !== 'start' && state !== 'pending') setPaged(true);
  const flat = !paged && !isTouchTranscript();
  return (
    <div
      ref={box}
      tabIndex={-1}
      data-testid="chat-history-boundary"
      aria-busy={loading}
      data-state={state}
      className={cn(
        'flex items-center justify-center gap-2 text-xs text-muted-foreground outline-none focus-visible:focus-line',
        flat ? 'h-0' : 'h-12',
      )}
      aria-live={state === 'error' ? undefined : 'polite'}
    >
      {state === 'loading' && (
        <div data-testid="chat-history-spinner">
          <StateRow state="loading" message={LOADING_EARLIER} onRetry={null} />
        </div>
      )}
      {state === 'error' && (
        <StateRow
          state="failed"
          message="Couldn’t load the earlier messages"
          reason={error ?? ''}
          onRetry={retry}
          testId="chat-load-earlier-retry"
        />
      )}
      {state === 'more' && (
        <Button data-testid="chat-load-earlier" variant="ghost" onClick={retry}>
          <ArrowUpIcon />
          Earlier messages
        </Button>
      )}
      {state === 'start' && !forkFolded && <Beginning>{BEGINNING}</Beginning>}
    </div>
  );
}

const NO_SUBSCRIBE = () => () => undefined;
const NOT_PENDING = () => false;

function useOlderPageGesture(
  load: ((target?: string) => Promise<boolean>) | undefined,
  hasMore: boolean,
  loading: boolean,
) {
  const scroll = useTranscriptScroll();
  useEffect(() => {
    const viewport = scroll?.viewportElement.current;
    if (!viewport || !hasMore || loading || !load) return;
    const nearTop = () => !scroll.landing?.() && viewport.scrollTop <= viewport.clientHeight;
    return listenForPageGesture(viewport, 'up', nearTop, load);
  }, [load, hasMore, loading, scroll]);
}
