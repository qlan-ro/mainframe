import { useCallback, useEffect, useState } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { chatControllerRegistry } from '../../runtime/chat-controller-registry';

/** How many chats stay ready behind the open one. */
const KEPT = 2;

/**
 * The open chat and the last ones before it, newest first. A chat that was archived, deleted, released or never sent
 * leaves as soon as it is out of sight.
 */
export function useKeptChats(main: string | null) {
  const [opened, setOpened] = useState<readonly string[]>([]);
  const listed = useAuiState((s) =>
    opened
      .filter((id) => id === main || s.threads.threadItems.some((item) => item.id === id && item.status === 'regular'))
      .join('\0'),
  );
  const alive = listed ? listed.split('\0') : [];
  const chats = main == null ? alive : [main, ...alive.filter((id) => id !== main)].slice(0, KEPT + 1);
  if (chats.join('\0') !== opened.join('\0')) setOpened(chats);

  /** Leaves the open chat alone: a view may report itself while it is still the one on screen. */
  const drop = useCallback((id: string) => {
    setOpened((current) => (current[0] === id ? current : current.filter((other) => other !== id)));
  }, []);
  useEffect(
    () =>
      chatControllerRegistry.subscribe(() =>
        setOpened((current) => {
          const left = current.filter((id, index) => index === 0 || chatControllerRegistry.get(id));
          return left.length === current.length ? current : left;
        }),
      ),
    [],
  );
  return { chats, drop };
}
