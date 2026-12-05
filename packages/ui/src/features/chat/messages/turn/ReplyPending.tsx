/**
 * The stand-in for a reply that has not begun (`view-model/placeholder.ts`). It draws nothing: the running turn's
 * progress indicator (`TurnProgress`) says the turn is being worked on, from the moment the message is sent. Never
 * zero-height: the virtualized list can't measure such a row.
 */
export function ReplyPending({ messageId }: { messageId: string }) {
  return <div data-testid="chat-reply-placeholder" data-message-id={messageId} aria-hidden className="h-px" />;
}
