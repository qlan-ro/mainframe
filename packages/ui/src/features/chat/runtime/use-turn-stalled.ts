import { useEffect, useState } from 'react';
import { getChatTurnHealth } from '@/lib/api/chats';
import { useChatExtras } from './chat-extras';

export function useTurnStalled(): boolean {
  const extras = useChatExtras();
  const port = extras?.port;
  const chatId = extras?.state.chatId;
  const run = extras?.state.runState;
  const running = extras?.state.chatConfig?.adapterId === 'codex' && run?.type === 'running';
  const [stalledFor, setStalledFor] = useState<typeof run>();

  useEffect(() => {
    if (!running || port == null || !chatId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const stalled = await getChatTurnHealth(port, chatId).then(
        (health) => health.stalled,
        () => false,
      );
      if (stopped) return;
      setStalledFor(stalled ? run : undefined);
      timer = setTimeout(poll, 15_000);
    };
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [running, port, chatId, run]);

  return running && stalledFor === run;
}
