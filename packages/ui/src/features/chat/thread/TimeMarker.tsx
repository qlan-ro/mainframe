import { useContext } from 'react';
import { FirstAfterFork } from './ForkHistory';
import { Checkpoint } from '../messages/Checkpoint';
import { useThreadMessagesSelector } from '../view-model/message-data';
import { useChatExtrasSelector } from '../runtime/chat-extras';
import { isPlaceholder } from '@qlan-ro/mainframe-client-core/transcript/view-model/placeholder';
import { timeMarker } from '@qlan-ro/mainframe-client-core/transcript/view-model/time-markers';

/** The centred time above a message, where the conversation starts, resumes or forks (T1b). */
export function TimeMarker({ index }: { index: number }) {
  const hasMore = useChatExtrasSelector((extras) => extras?.state.historyWindow?.hasMore === true);
  const startsFork = useContext(FirstAfterFork) === index && index > 0;
  // The stand-in is dated now: after a long run it would claim a gap.
  const label = useThreadMessagesSelector((messages) =>
    isPlaceholder(messages[index])
      ? null
      : startsFork
        ? timeMarker(messages.slice(index, index + 1), 0, true, new Date())
        : timeMarker(messages, index, !hasMore, new Date()),
  );
  if (!label) return null;
  return (
    <Checkpoint data-testid="chat-time-marker" className="mt-1 -mb-1 mf-tr-clock text-(--mf-tr-muted) tabular-nums">
      {label}
    </Checkpoint>
  );
}
