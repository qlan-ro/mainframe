import { hasTraceEvents, noteScrollTrace } from '../thread/scroll-trace-events';
import type { ChatStateEvent, ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';

export function traceChatDispatch(
  chatId: string,
  event: ChatStateEvent,
  before: ChatThreadState,
  after: ChatThreadState,
) {
  if (!hasTraceEvents(chatId)) return;
  if (event.type === 'run.started') noteScrollTrace(chatId, event.type, Number(event.optimistic === true));
  if (event.type === 'run.stopped') noteScrollTrace(chatId, event.type);
  const previous = before.pendingUserMessages;
  const current = after.pendingUserMessages;
  if (previous === current) return;
  for (const id of Object.keys(current)) {
    if (!Object.prototype.hasOwnProperty.call(previous, id)) noteScrollTrace(chatId, 'local.added', `local:${id}`);
  }
  for (const id of Object.keys(previous)) {
    if (!Object.prototype.hasOwnProperty.call(current, id)) noteScrollTrace(chatId, 'local.removed', `local:${id}`);
  }
}
