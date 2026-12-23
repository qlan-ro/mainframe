import { UsersIcon, WifiOffIcon, XIcon } from 'lucide-react';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { audienceText, personName, useAudience, type Scope } from './audience';
import { draftKey } from './drafts';
import { SharedBotThread } from './SharedBotThread';
import { useBotSession, type SessionState } from './use-bot-session';

function Notice({ state }: { state: SessionState }) {
  if (state.status === 'lost')
    return (
      <Alert variant="fail" data-testid="shared-bot-lost">
        <AlertTitle>Conversation unavailable</AlertTitle>
        <AlertDescription>{state.message}</AlertDescription>
      </Alert>
    );
  if (state.status === 'offline')
    return (
      <div
        role="status"
        data-testid="shared-bot-offline"
        className="flex items-start gap-2.5 rounded-md border border-warning-border bg-warning-surface p-3 text-sm"
      >
        <WifiOffIcon className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
        <div className="min-w-0 space-y-1">
          <p className="font-medium text-foreground">Waiting for the bot’s worker</p>
          <p className="text-muted-foreground">
            The conversation is hidden until the worker answers and access is checked again.
          </p>
        </div>
      </div>
    );
  return (
    <p role="status" className="py-4 text-sm text-muted-foreground" data-testid="shared-bot-loading">
      Checking access…
    </p>
  );
}

function Header({ bot, audience, onClose }: { bot: SharedBot; audience: string; onClose: () => void }) {
  return (
    <header className="flex min-w-0 items-center gap-2 border-b border-border py-2 pr-2 pl-4">
      <UsersIcon className="size-4 shrink-0" aria-hidden />
      <h2 className="max-w-1/2 shrink-0 truncate text-sm font-medium">{bot.name}</h2>
      <span className="shrink-0 text-meta text-muted-foreground">Shared</span>
      <p className="min-w-0 flex-1 truncate text-meta text-muted-foreground" title={audience}>
        {audience}
      </p>
      <Button variant="ghost" size="icon-sm" aria-label="Close" data-testid="shared-bot-close" onClick={onClose}>
        <XIcon />
      </Button>
    </header>
  );
}

interface Props {
  scope: Scope;
  bot: SharedBot;
  /** Another session than the reader's own chat with the bot. */
  sessionId?: string;
  /** Opens the reader's own chat with the bot. */
  onAsk: () => void;
  onClose: () => void;
}

/** One conversation with a shared bot, filling the main column. */
export function SharedBotView({ scope, bot, sessionId, onAsk, onClose }: Props) {
  const audience = useAudience(scope, bot.audienceRevision);
  const { state, ...actions } = useBotSession(scope, bot, sessionId);
  const session = state.status === 'ready' ? state.session : undefined;
  const reader = scope.project.membershipId;
  const owner = session?.membershipId ?? reader;
  return (
    <section
      aria-label={`Conversation with ${bot.name}`}
      data-testid="shared-bot-view"
      className="flex min-h-0 min-w-0 flex-1 flex-col bg-background"
    >
      <Header bot={bot} audience={audienceText(audience, bot.workerId)} onClose={onClose} />
      {state.status === 'ready' ? (
        <div className="min-h-0 flex-1">
          <SharedBotThread
            chat={{
              ...actions,
              bot,
              session,
              mine: owner === reader,
              starter: personName(audience, owner, reader),
              draft: draftKey(scope.account.profile.id, scope.project.id, reader, bot.id),
              ask: onAsk,
            }}
          />
        </div>
      ) : (
        <div className="mx-auto w-full max-w-xl p-5">
          <Notice state={state} />
        </div>
      )}
    </section>
  );
}
