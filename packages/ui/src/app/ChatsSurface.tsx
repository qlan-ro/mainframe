import { useSessionTabShortcuts } from '@/features/session-tabs/use-session-tab-shortcuts';
import { useSessionTabsSync } from '@/features/session-tabs/use-session-tabs-sync';
import { SurfaceHost } from '../layout/SurfaceHost';

export function ChatsSurface() {
  useSessionTabsSync();
  useSessionTabShortcuts();
  return <SurfaceHost />;
}
