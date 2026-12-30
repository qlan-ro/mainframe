import { useAuiState } from '@assistant-ui/react';
import { useSideChatScope } from '@/features/side-chat/side-chat-scope';
import { useBotLook } from '../../messages/bot/bot-look';

/** A session has a side chat once it has started. A bot's chat and a side chat have none. */
export function useCanAskSide(): boolean {
  const started = useAuiState((s) => s.threadListItem?.status === 'regular');
  const side = useSideChatScope() !== null;
  const bot = useBotLook() !== null;
  return started && !side && !bot;
}
