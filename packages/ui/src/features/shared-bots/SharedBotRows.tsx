import { UsersIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { openDirectConversation } from './api';
import { useSharedBots } from './bots';

export function SharedBotRows({ localId }: { localId: string }) {
  const bots = useSharedBots(localId);
  if (bots.length === 0) return null;
  return (
    <ul aria-label="Shared bots" className="flex flex-col" data-testid="shared-bot-rows">
      {bots.map((bot) => (
        <li key={bot.id} className="min-w-0">
          <Button
            variant="ghost"
            size="sm"
            className="w-full min-w-0 justify-start gap-2 px-1 font-normal focus-visible:focus-line-inset"
            aria-label={`${bot.name}, shared on ${bot.workerName}`}
            data-testid={`shared-bot-open-${bot.id}`}
            onClick={() => openDirectConversation(localId, bot.id)}
          >
            <UsersIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate text-left">{bot.name}</span>
            <span className="shrink-0 text-meta text-muted-foreground">Shared</span>
          </Button>
        </li>
      ))}
    </ul>
  );
}
