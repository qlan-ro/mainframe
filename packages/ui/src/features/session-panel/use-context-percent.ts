import { useChatExtras } from '@/features/chat/runtime/chat-extras';
import { deriveContextPct } from '@/features/chat/thread/session-bar-status';

export function useContextPercent(precision?: 'raw'): number | null {
  const state = useChatExtras()?.state;
  return state?.chatConfig == null ? null : deriveContextPct(state, precision);
}
