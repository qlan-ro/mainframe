import { CircleAlertIcon, CloudOffIcon, UsersIcon } from 'lucide-react';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { FadeLabel } from '@/components/ui/fade-label';
import { SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { openDirectConversation } from './api';
import { useBotIssue, useBotWaits } from './listed-chats';
import { useSharedBots } from './bots';

const ISSUES = { offline: 'Offline', unavailable: 'Not in this build' };

function Row({ localId, bot, onOpen }: { localId: string; bot: SharedBot; onOpen: () => void }) {
  const issue = useBotIssue(localId, bot.id);
  const waits = useBotWaits(localId, bot.id);
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size="sm"
        className="text-body"
        aria-label={`${bot.name}, shared on ${bot.workerName}${issue ? `, ${ISSUES[issue].toLowerCase()}` : ''}${waits ? ', needs you' : ''}`}
        data-testid={`shared-bot-open-${bot.id}`}
        onClick={() => {
          openDirectConversation(localId, bot.id);
          onOpen();
        }}
      >
        <UsersIcon aria-hidden className="text-muted-foreground" />
        <FadeLabel className="flex-1">{bot.name}</FadeLabel>
        {issue === 'offline' && <CloudOffIcon aria-hidden className="text-muted-foreground" />}
        {waits && <CircleAlertIcon aria-hidden data-testid={`shared-bot-waits-${bot.id}`} className="text-warning" />}
        <span className="shrink-0 text-meta text-muted-foreground">{issue ? ISSUES[issue] : 'Shared'}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

export function SharedBotRows({ localId, onOpen }: { localId: string; onOpen: () => void }) {
  return useSharedBots(localId).map((bot) => <Row key={bot.id} localId={localId} bot={bot} onOpen={onOpen} />);
}
