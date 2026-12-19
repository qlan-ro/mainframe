import { EyeIcon, MessageSquareIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { openSharedSession } from './api';
import { personName, useAudience, type Scope } from './audience';
import { useSharedBotList } from './bots';
import { useBotSessions, type BotSessionEntry } from './use-bot-sessions';

function when(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function Rows({ localId, scope, entries }: { localId: string; scope: Scope; entries: BotSessionEntry[] }) {
  const audience = useAudience(scope);
  const mine = scope.project.membershipId;
  return (
    <ul aria-label="Shared bot sessions" className="flex flex-col" data-testid="shared-bot-sessions">
      {entries.map((entry) => {
        const own = entry.membershipId === mine;
        const who = personName(audience, entry.membershipId, mine);
        const Icon = own ? MessageSquareIcon : EyeIcon;
        return (
          <li key={`${entry.bot.id}:${entry.id}`} className="min-w-0">
            <Button
              variant="ghost"
              size="sm"
              className="w-full min-w-0 justify-start gap-2 px-1 font-normal focus-visible:focus-line-inset"
              data-testid={`shared-bot-session-${entry.bot.id}-${entry.id}`}
              onClick={() => openSharedSession(localId, entry.bot.id, entry.id)}
            >
              <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-left">
                {entry.bot.name} · {who}
                {entry.kind === 'consult' ? ' · request' : ''}
              </span>
              <span className="shrink-0 text-meta text-muted-foreground">{when(entry.updatedAt)}</span>
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

export function SharedBotSessions({ localId }: { localId: string }) {
  const { scope, list } = useSharedBotList(localId);
  const entries = useBotSessions(scope, list?.bots ?? []);
  if (!scope || entries.length === 0) return null;
  return <Rows localId={localId} scope={scope} entries={entries} />;
}
