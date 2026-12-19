import { EyeIcon, UsersIcon, WifiOffIcon } from 'lucide-react';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { audienceText, personName, useAudience, type Audience, type Scope } from './audience';
import { BotComposer } from './BotComposer';
import { BotTranscript } from './BotTranscript';
import { draftKey } from './drafts';
import { RunControls, type RunActions } from './RunControls';
import { useBotSession, type SessionState } from './use-bot-session';

type Props = { scope: Scope; bot: SharedBot; sessionId?: string; onClose: () => void };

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

function Body({ scope, bot, audience, state, send, ...actions }: BodyProps) {
  if (state.status !== 'ready') return <Notice state={state} />;
  const mine = scope.project.membershipId;
  const session = state.session;
  const owner = session?.membershipId ?? mine;
  const initiator = owner === mine;
  const writable = !session || (session.kind === 'direct' && initiator);
  const starter = personName(audience, owner, mine);
  return (
    <>
      <div className="min-h-0 space-y-3 overflow-auto pr-1">
        {!initiator && (
          <p className="flex items-center gap-1.5 text-meta text-muted-foreground" data-testid="shared-bot-readonly">
            <EyeIcon className="size-3.5 shrink-0" aria-hidden="true" />
            Started by {starter} · read-only and live. You can’t send messages, approve or stop this run.
          </p>
        )}
        <BotTranscript
          rows={session?.rows ?? []}
          sender={starter}
          botName={bot.name}
          empty={`Ask ${bot.name} something. This is your own conversation with the shared bot.`}
        />
      </div>
      {session && <RunControls session={session} initiator={initiator} starter={starter} {...actions} />}
      {writable && (
        <BotComposer
          draft={draftKey(scope.account.profile.id, scope.project.id, scope.project.membershipId, bot.id)}
          botName={bot.name}
          audience={`Everyone with access to ${bot.workerName}`}
          busy={Boolean(session?.running)}
          send={send}
        />
      )}
    </>
  );
}

type BodyProps = Omit<Props, 'onClose' | 'sessionId'> &
  RunActions & {
    audience: Audience;
    state: SessionState;
    send: (question: string, requestId: string) => Promise<void>;
  };

export function SharedBotDialog({ scope, bot, sessionId, onClose }: Props) {
  const audience = useAudience(scope, bot.audienceRevision);
  const { state, send, stop, decide, review } = useBotSession(scope, bot, sessionId);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="h-[85vh] max-h-[85vh] grid-rows-[auto_minmax(0,1fr)_auto_auto_auto] gap-4 sm:max-w-3xl"
        data-testid="shared-bot-dialog"
      >
        <DialogHeader>
          <div className="flex min-w-0 items-center gap-2">
            <DialogTitle className="min-w-0 flex-1 truncate">{bot.name}</DialogTitle>
            <Badge variant="secondary">
              <UsersIcon />
              Shared
            </Badge>
          </div>
          <DialogDescription>{audienceText(audience, bot.workerId)}</DialogDescription>
        </DialogHeader>
        <Body
          scope={scope}
          bot={bot}
          audience={audience}
          state={state}
          send={send}
          stop={stop}
          decide={decide}
          review={review}
        />
        <DialogFooter>
          <Button size="sm" variant="outline" data-testid="shared-bot-close" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
