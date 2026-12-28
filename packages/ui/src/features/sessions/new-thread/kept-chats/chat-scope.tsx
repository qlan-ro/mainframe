import { useMemo, useState, type ReactNode } from 'react';
import { AuiConfig, AuiProvider, useAui } from '@assistant-ui/react';
import { ThreadClient } from '@assistant-ui/core/store/internal';
import { Derived } from '@assistant-ui/store';

/**
 * Binds everything inside to one chat, whichever chat is open. It reads the runtime assistant-ui keeps for that chat,
 * so there is still one message box, one draft and one stream per chat.
 */
export function ChatScope({ id, children }: { id: string; children: ReactNode }) {
  const aui = useAui();
  // assistant-ui builds a new client each time another chat opens. Following it would render every kept row again, and
  // all that differs is the open chat, which this scope replaces.
  const [parent, setParent] = useState(aui);
  if (parent.threads !== aui.threads) setParent(aui);
  const { threads } = parent;
  const runtime = useMemo(() => threads.__internal_getAssistantRuntime!()!.threads.getById(id), [threads, id]);
  const config = AuiConfig({
    thread: ThreadClient({ runtime }),
    threadListItem: Derived({
      source: 'threads',
      query: { type: 'id', id },
      get: (client) => client.threads.item({ id }),
    }),
    composer: Derived({ source: 'thread', query: {}, get: (client) => client.thread.composer() }),
  });
  return (
    <AuiProvider extends={parent} config={config}>
      {children}
    </AuiProvider>
  );
}
