import { createContext, useContext, useEffect, useState } from 'react';
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { useTakeBack } from '../outbox/use-bring-back';
import { useChatExtrasSelector } from '../runtime/chat-extras';
import { useMessageSelector } from '../view-model/message-data';

/** Where the message box is outside this page (the phone), it takes the message back itself. */
export const NativeTakeBack = createContext<((ref: QueuedMessageRef) => void) | null>(null);

const READ_WITHIN_MS = 1000;

/** True once the message has waited longer than a read normally takes. A clock that is off by more counts from now. */
function useWaitedLong(sentAt: number): boolean {
  const [long, setLong] = useState(() => Date.now() - sentAt > READ_WITHIN_MS);
  useEffect(() => {
    if (long) return;
    const left = Math.min(READ_WITHIN_MS, Math.max(0, sentAt + READ_WITHIN_MS - Date.now()));
    const timer = setTimeout(() => setLong(true), left);
    return () => clearTimeout(timer);
  }, [long, sentAt]);
  return long;
}

function TakeBack({ message }: { message: QueuedMessageRef }) {
  const native = useContext(NativeTakeBack);
  const toMessageBox = useTakeBack();
  const [busy, setBusy] = useState(false);
  const takeBack = () => {
    if (native) return native(message);
    setBusy(true);
    void toMessageBox(message).finally(() => setBusy(false));
  };
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      data-testid="chat-user-message-take-back"
      aria-disabled={busy}
      onClick={busy ? undefined : takeBack}
      className="-mr-2 font-semibold text-accent-ink aria-disabled:opacity-50"
    >
      Take back
    </Button>
  );
}

/** Under a message sent into running work, until the agent has read it. */
export function UnreadLine({ messageId }: { messageId: string }) {
  const sentAt = useMessageSelector((message) => message.createdAt?.getTime() ?? 0);
  const message = useChatExtrasSelector((extras) =>
    Object.values(extras?.queued ?? {}).find((ref) => ref.messageId === messageId),
  );
  // Codex gives nothing back once it has the message.
  const codex = useChatExtrasSelector((extras) => extras?.state.chatConfig?.adapterId === 'codex');
  const waitedLong = useWaitedLong(sentAt);
  if (!waitedLong || !message) return null;
  // Mainframe still has it.
  const held = message.pauseReason;
  return (
    <div className="-mt-2 flex flex-wrap items-center justify-end text-xs text-muted-foreground">
      <span role="status" data-testid="chat-user-message-unread">
        Not read yet. {held ?? 'The agent reads it when this step ends'}.
      </span>
      {(held || !codex) && <TakeBack message={message} />}
    </div>
  );
}
