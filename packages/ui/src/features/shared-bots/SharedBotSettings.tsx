import { useState } from 'react';
import { PlusIcon, UsersIcon } from 'lucide-react';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { mfToast } from '@/lib/toast';
import { openDirectConversation } from './api';
import { audienceText, personName, useAudience, type Audience, type Scope } from './audience';
import { refreshSharedBots, useSharedBotList, type BotList } from './bots';
import { CreateSharedBotDialog } from './CreateSharedBotDialog';

function BotItem({
  localId,
  bot,
  audience,
  mine,
}: {
  localId: string;
  bot: SharedBot;
  audience: Audience;
  mine: string;
}) {
  return (
    <li
      className="flex min-w-0 items-start gap-2 rounded-md border border-border p-3"
      data-testid={`shared-bot-settings-${bot.id}`}
    >
      <UsersIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="truncate text-sm font-medium">{bot.name}</p>
        <p className="text-meta text-muted-foreground">
          Template revision {bot.templateRevision} · created by {personName(audience, bot.createdBy, mine)}
        </p>
        <p className="text-meta text-muted-foreground">
          {audienceText(audience, bot.workerId)} can read every conversation.
        </p>
      </div>
      <Button
        size="sm"
        variant="outline"
        data-testid={`shared-bot-settings-open-${bot.id}`}
        onClick={() => openDirectConversation(localId, bot.id)}
      >
        Open
      </Button>
    </li>
  );
}

function BotItems({ localId, scope, list }: { localId: string; scope: Scope; list: BotList | undefined }) {
  const audience = useAudience(scope);
  if (!list || list.status === 'loading')
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Loading shared bots…
      </p>
    );
  if (list.status === 'failed' && list.bots.length === 0)
    return (
      <Alert variant="fail" data-testid="shared-bot-settings-error">
        <AlertDescription>Couldn’t load shared bots. They’ll appear when the project reconnects.</AlertDescription>
      </Alert>
    );
  if (list.bots.length === 0)
    return (
      <p className="text-sm text-muted-foreground" data-testid="shared-bot-settings-empty">
        No shared bots yet.
      </p>
    );
  return (
    <ul className="grid gap-2" aria-label="Shared bots">
      {list.bots.map((bot) => (
        <BotItem key={bot.id} localId={localId} bot={bot} audience={audience} mine={scope.project.membershipId} />
      ))}
    </ul>
  );
}

export function SharedBotSettings({ localId }: { localId: string }) {
  const { scope, list } = useSharedBotList(localId);
  const [creating, setCreating] = useState(false);
  if (!scope) return null;
  const owner = scope.project.role === 'owner';
  return (
    <section className="grid gap-3 pt-2" data-testid="shared-bot-settings">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-medium">Shared bots</h3>
          <p className="text-xs text-muted-foreground">
            Bots on a project worker. Each member gets one direct conversation, and everyone with worker access can read
            them all.
          </p>
        </div>
        {owner && (
          <Button size="sm" data-testid="shared-bot-create-open" onClick={() => setCreating(true)}>
            <PlusIcon />
            Create shared bot…
          </Button>
        )}
      </div>
      <BotItems localId={localId} scope={scope} list={list} />
      {creating && (
        <CreateSharedBotDialog
          scope={scope}
          onClose={() => setCreating(false)}
          onCreated={(bot) => {
            setCreating(false);
            void refreshSharedBots(localId);
            mfToast.success(`${bot.name} is ready under Bots.`);
          }}
        />
      )}
    </section>
  );
}
