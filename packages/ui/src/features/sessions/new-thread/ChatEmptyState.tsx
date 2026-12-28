import { useChatExtrasSelector } from '@/features/chat/runtime/chat-extras';
import { FirstRunState } from './FirstRunState';
import { NewSessionState } from './NewSessionState';

export function ChatEmptyState({ variant }: { variant: 'welcome' | 'firstrun' }) {
  const hasSession = useChatExtrasSelector((extras) => Boolean(extras?.state.chatConfig?.id));
  if (hasSession) return null;
  return variant === 'firstrun' ? <FirstRunState /> : <NewSessionState />;
}
