import { ChatHeaderParentLink } from '@/features/chat/thread/ChatHeaderParentLink';
import { SideChatToggle } from '@/features/side-chat/SideChatToggle';

/** The header's one slot for what can be done with the open session (D78). */
export function SessionActions() {
  return (
    <>
      <ChatHeaderParentLink />
      <SideChatToggle />
    </>
  );
}
