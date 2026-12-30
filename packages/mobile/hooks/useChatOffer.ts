import { useEffect, useState } from 'react';
import { readChatOffer, type StandingOffer } from '../lib/chat-offer';
import { useSharedDirectory } from '../lib/shared-bots/directory';

const REFRESH_MS = 15_000;

/** Read again while an offer is out: the chat comes to rest, or goes on, without a turn of its own. */
export function useChatOffer(chatId: string | undefined, resumed: number): StandingOffer | undefined {
  const [offer, setOffer] = useState<StandingOffer>();
  const [round, next] = useState(0);
  const projects = useSharedDirectory((s) => s.projects);
  useEffect(() => {
    if (!chatId) return;
    let current = true;
    readChatOffer(chatId).then(
      (read) => current && setOffer(read),
      (error: unknown) => console.warn('[chat] could not read the hand-off of the chat', error),
    );
    return () => void (current = false);
  }, [chatId, resumed, round, projects]);
  const offered = offer !== undefined;
  useEffect(() => {
    if (!chatId || !offered) return;
    const timer = setInterval(() => next((n) => n + 1), REFRESH_MS);
    return () => clearInterval(timer);
  }, [chatId, offered]);
  const takeBack = offer?.takeBack;
  return offer && { ...offer, takeBack: takeBack && (() => takeBack().finally(() => next((n) => n + 1))) };
}
