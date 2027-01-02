import { Hint } from '@/components/ui/hint';
import { Button } from '@/components/ui/button';
import { useProjectSettings } from '../projects/project-settings-store';
import { Settings } from 'lucide-react';
import { WifiOffIcon } from 'lucide-react';
import { faceFromId } from '@qlan-ro/mainframe-client-core/projects/bot-faces';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { mayStop } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { conversationProps } from '@/lib/conversation-focus';
import { GuestHeader } from '../chat/thread/GuestHeader';
import { useSharedBotVoice } from '../voice/SharedBotVoice';
import { otherReaders, personName, useAudience, type Scope } from './audience';
import { draftKey } from './drafts';
import { SharedBotThread } from './SharedBotThread';
import { useBotSession, type SessionState } from './use-bot-session';

function Notice({ state, worker }: { state: SessionState; worker: string }) {
  if (state.status === 'lost')
    return (
      <Alert variant="fail" data-testid="shared-bot-lost">
        <AlertTitle>Chat unavailable</AlertTitle>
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
            The chat is hidden until the worker answers and access is checked again. If this bot has never answered,
            whoever runs {worker} has to start the bot’s service there.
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

interface Props {
  scope: Scope;
  /** The local copy of the project the bot is in. */
  localId: string;
  bot: SharedBot;
  /** Another session than the reader's own chat with the bot. */
  sessionId?: string;
  /** Opens the reader's own chat with the bot. */
  onAsk: () => void;
}

/** One conversation with a shared bot, filling the main column. */
export function SharedBotView({ scope, localId, bot, sessionId, onAsk }: Props) {
  const show = useProjectSettings((s) => s.showBot);
  const audience = useAudience(scope, bot.audienceRevision);
  const { state, ...actions } = useBotSession(scope, bot, sessionId);
  const voice = useSharedBotVoice(scope, localId, bot);
  const session = state.status === 'ready' ? state.session : undefined;
  const reader = scope.project.membershipId;
  const owner = session?.membershipId ?? reader;
  return (
    <section
      aria-label={`Chat with ${bot.name}`}
      data-testid="shared-bot-view"
      {...conversationProps(`shared-bot:${sessionId ?? bot.id}`)}
      className="flex min-h-0 min-w-0 flex-1 flex-col bg-background"
    >
      <GuestHeader projectId={localId} name={bot.name} face={faceFromId(bot.id)} note="Shared">
        {!bot.removedAt && (
          <Hint label="Settings">
            <Button
              size="icon"
              variant="ghost"
              data-testid="shared-chat-settings"
              aria-label={bot.name + ' settings'}
              onClick={() => show(localId, 'shared:' + bot.id)}
            >
              <Settings />
            </Button>
          </Hint>
        )}
      </GuestHeader>
      {state.status === 'ready' ? (
        <div className="min-h-0 flex-1">
          <SharedBotThread
            chat={{
              ...actions,
              bot,
              session,
              mine: owner === reader,
              canStop: mayStop(session, owner === reader),
              starter: personName(audience, owner, reader),
              readers: otherReaders(audience, bot, reader),
              draft: draftKey(scope.account.profile.id, scope.project.id, reader, bot.id),
              voice,
              ask: onAsk,
            }}
          />
        </div>
      ) : (
        <div className="mx-auto w-full max-w-xl p-5">
          <Notice state={state} worker={bot.workerName} />
        </div>
      )}
    </section>
  );
}
