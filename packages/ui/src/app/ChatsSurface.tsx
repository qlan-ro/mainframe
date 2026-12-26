import { useRecentChatNavigation } from '@/features/recent-chats/use-recent-chats';
import { useWaitingTerminals } from '@/features/terminal/use-waiting-terminals';
import { SurfaceHost } from '../layout/SurfaceHost';

export function ChatsSurface() {
  useRecentChatNavigation();
  useWaitingTerminals();
  return <SurfaceHost />;
}
