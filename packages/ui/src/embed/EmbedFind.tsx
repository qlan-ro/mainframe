import { useEffect } from 'react';
import { Search } from 'lucide-react';
import { FindBar } from '@/features/chat/find/FindBar';
import { DaemonFind } from '@/features/chat/find/DaemonFind';
import { useFindInChatStore } from '@/features/chat/find/find-in-chat-store';

export function EmbedFind() {
  const { isOpen, open, close } = useFindInChatStore();
  useEffect(() => close, [close]);
  return (
    <>
      {isOpen ? (
        <FindBar />
      ) : (
        <button
          type="button"
          className="self-end min-h-11 min-w-11 grid place-items-center text-muted-foreground"
          aria-label="Find in chat"
          data-testid="embed-find"
          onClick={open}
        >
          <Search size={18} />
        </button>
      )}
      <DaemonFind />
    </>
  );
}
