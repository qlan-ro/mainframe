import { Bot } from 'lucide-react';
import { FadeLabel } from '@/components/ui/fade-label';
import { SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import type { RemoteBot } from './placement-store';
import { useRemoteBots } from './mac-bots';
import { useActiveWorkerId, workerLabel } from './worker-client';

/** Private specialists created on another worker: a click opens them there. */
export function RemoteBotRows({ projectId, open }: { projectId: string; open: (bot: RemoteBot) => void }) {
  const workerId = useActiveWorkerId();
  return useRemoteBots({ workerId, projectId }).map((bot) => (
    <SidebarMenuItem key={`${bot.workerId}:${bot.botId}`}>
      <SidebarMenuButton
        size="sm"
        className="text-body"
        data-testid={`project-remote-bot-${projectId}-${bot.botId}`}
        onClick={() => open(bot)}
      >
        <Bot className="text-muted-foreground" />
        <FadeLabel className="flex-1">{bot.name}</FadeLabel>
        <span className="shrink-0 text-meta text-muted-foreground">{workerLabel(bot.workerId)}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  ));
}
