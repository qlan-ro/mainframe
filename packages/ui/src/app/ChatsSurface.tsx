import { useRecentChatNavigation } from '@/features/recent-chats/use-recent-chats';
import { SurfaceHost } from '../layout/SurfaceHost';

export function ChatsSurface() {
  useRecentChatNavigation();
  return <SurfaceHost />;
}
