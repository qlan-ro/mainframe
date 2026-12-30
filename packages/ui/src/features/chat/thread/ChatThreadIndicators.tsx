import { useThreadMessagesSelector } from '../view-model/message-data';
import { useSideAwareThreadId } from '@/features/side-chat/side-chat-scope';
import { LOADING_MIN_VISIBLE_MS, useDelayedVisible } from '@/lib/use-delayed-visible';
import { useChatExtras } from '../runtime/chat-extras';
import { CenteredState } from '@/features/shared/CenteredState';
import { errorMessage } from '@/lib/error-message';
import { messageCount } from '@qlan-ro/mainframe-client-core/transcript/view-model/placeholder';

export function LoadErrorBanner() {
  const extras = useChatExtras();
  if (extras?.state.loadState.type !== 'error') return null;
  const { error } = extras.state.loadState;
  return (
    <div data-testid="chat-thread-load-error" className="my-8">
      <CenteredState
        state="failed"
        message="Couldn’t load this session"
        reason={errorMessage(error)}
        onRetry={() => extras.retry()}
        testId="chat-thread-load-retry"
      />
    </div>
  );
}

/** Shown only when a load outlasts this, so a cached or fast open never flashes it. */
export const LOADING_DELAY_MS = 200;

export function ChatThreadLoadingSpinner() {
  const extras = useChatExtras();
  const threadId = useSideAwareThreadId();
  // assistant-ui's stand-in for the coming reply is no history.
  const messages = useThreadMessagesSelector(messageCount);
  const loadState = extras?.state.loadState.type;
  const loading = loadState === 'loading' && messages === 0;
  const visible = useDelayedVisible(loading, {
    delay: LOADING_DELAY_MS,
    minVisible: LOADING_MIN_VISIBLE_MS,
    resetKey: threadId,
  });
  // An error replaces the spinner at once; so do the first messages.
  if (!visible || loadState === 'error' || messages > 0) return null;
  return (
    <div data-testid="chat-thread-loading" className="absolute inset-0 flex">
      <CenteredState
        state="loading"
        message="Loading this session…"
        onRetry={() => extras?.retry()}
        testId="chat-thread-loading-retry"
      />
    </div>
  );
}
