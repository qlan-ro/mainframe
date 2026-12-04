/** An assistant message that isn't part of a turn's work: the error a turn ended on. */
import { MessagePrimitive } from '@assistant-ui/react';
import { useMainframeMeta, useMessageId } from '../view-model/message-data';
import { AssistantErrorBlock } from './AssistantErrorBlock';

export function AssistantMessage() {
  const { errorText } = useMainframeMeta();
  const messageId = useMessageId();
  if (!errorText) return null;
  return (
    <MessagePrimitive.Root data-testid="chat-assistant-message" data-message-id={messageId} className="pt-2 pb-4">
      <AssistantErrorBlock text={errorText} />
    </MessagePrimitive.Root>
  );
}
