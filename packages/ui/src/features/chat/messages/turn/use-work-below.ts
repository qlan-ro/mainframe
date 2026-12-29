import { isPlaceholder } from '@qlan-ro/mainframe-client-core/transcript/view-model/placeholder';
import { useMessageId, useThreadMessagesSelector } from '../../view-model/message-data';
import { useTurnSelector } from './turn-context';

/** Whether the line of the turn's work follows this message, or will once the reply on its way begins. */
export function useWorkBelow(): boolean {
  const id = useMessageId();
  const next = useThreadMessagesSelector((messages) => {
    const after = messages[messages.findIndex((message) => message.id === id) + 1];
    return after && isPlaceholder(after) ? '' : after?.id;
  });
  const header = useTurnSelector(({ model }) => !!next && model.slices.get(next)?.header === true, false);
  return next === '' || header;
}
