import { useNow } from '@/lib/use-now';
import { formatCompactTime } from '../sessions/compact-time';
import { AtSignIcon, EyeIcon, MessageSquareIcon, WifiOffIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { openSharedSession } from './api';
import { personName, useAudience, type Scope } from './audience';
import { useSharedBotList } from './bots';
import { useBotSessions, type BotListIssue, type BotSessionEntry } from './use-bot-sessions';

function Rows({ localId, scope, entries }: { localId: string; scope: Scope; entries: BotSessionEntry[] }) {
  const now = useNow();
  const audience = useAudience(scope);
  const mine = scope.project.membershipId;
  return (
    <ul aria-label="Shared bot sessions" className="flex flex-col" data-testid="shared-bot-sessions">
      {entries.map((entry) => {
        const own = entry.membershipId === mine;
        const who = personName(audience, entry.membershipId, mine);
        const updated = Date.parse(entry.updatedAt);
        const label = [entry.bot.name, who, entry.kind === 'consult' ? 'request' : ''].filter(Boolean).join(' · ');
        const Icon = entry.kind === 'consult' ? AtSignIcon : own ? MessageSquareIcon : EyeIcon;
        return (
          <li key={`${entry.bot.id}:${entry.id}`} className="min-w-0">
            <Button
              title={label}
              aria-label={label}
              variant="ghost"
              size="sm"
              className="w-full min-w-0 justify-start gap-2 px-1 font-normal focus-visible:focus-line-inset"
              data-testid={`shared-bot-session-${entry.bot.id}-${entry.id}`}
              onClick={() => openSharedSession(localId, entry.bot.id, entry.id)}
            >
              <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 truncate text-left">{entry.bot.name}</span>
              <span className="max-w-[40%] shrink-0 truncate text-meta text-muted-foreground">{who}</span>
              {Number.isFinite(updated) && (
                <span className="ml-auto shrink-0 text-meta text-muted-foreground">
                  {formatCompactTime(updated, now)}
                </span>
              )}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

function Issues({ issues }: { issues: BotListIssue[] }) {
  return (
    <ul aria-label="Unavailable shared bot sessions" className="flex flex-col">
      {issues.map(({ bot, status }) => (
        <li
          key={bot.id}
          role="status"
          data-testid={`shared-bot-sessions-${status}-${bot.id}`}
          className="flex min-w-0 items-center gap-2 px-1 py-1 text-meta text-muted-foreground"
        >
          <WifiOffIcon className="size-3.5 shrink-0 text-warning" aria-hidden="true" />
          <span className="min-w-0 whitespace-normal wrap-anywhere">
            {status === 'offline'
              ? `Waiting for ${bot.name} to reconnect`
              : `This build can’t show sessions for ${bot.name}`}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function SharedBotSessions({ localId }: { localId: string }) {
  const { scope, list } = useSharedBotList(localId);
  const { entries, issues } = useBotSessions(scope, list?.bots ?? []);
  if (!scope) return null;
  return (
    <>
      {entries.length > 0 && <Rows localId={localId} scope={scope} entries={entries} />}
      {issues.length > 0 && <Issues issues={issues} />}
    </>
  );
}
