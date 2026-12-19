import { EyeIcon, GitForkIcon, WifiOffIcon } from 'lucide-react';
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
import { PlainTranscript } from './PlainTranscript';
import { useFollowSession, type FollowSessionInput } from './use-follow-session';

export type FollowDialogProps = FollowSessionInput;

type FollowState = ReturnType<typeof useFollowSession>;

function FollowStatusNotice({ state }: { state: FollowState }) {
  if (state.status === 'loading') {
    return (
      <p role="status" className="py-4 text-sm text-muted-foreground" data-testid="follow-loading">
        Checking access…
      </p>
    );
  }
  if (state.status === 'unavailable') {
    return (
      <Alert variant="fail" data-testid="follow-unavailable">
        <AlertTitle>Session unavailable</AlertTitle>
        <AlertDescription>{state.loadError}</AlertDescription>
      </Alert>
    );
  }
  if (state.status === 'revoked') {
    return (
      <Alert variant="fail" data-testid="follow-revoked">
        <AlertTitle>Sharing ended</AlertTitle>
        <AlertDescription>
          This session is no longer shared. Any private fork you already saved stays available.
        </AlertDescription>
      </Alert>
    );
  }
  if (state.status === 'offline') {
    return (
      <div
        role="status"
        data-testid="follow-offline"
        className="flex items-start gap-2.5 rounded-md border border-warning-border bg-warning-surface p-3 text-sm"
      >
        <WifiOffIcon className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
        <div className="min-w-0 space-y-1">
          <p className="font-medium text-foreground">Waiting for the session’s worker</p>
          <p className="text-muted-foreground">
            The transcript is hidden while the worker is offline. Access will be checked again when it reconnects.
          </p>
        </div>
      </div>
    );
  }
  return (
    <p role="status" className="py-4 text-sm text-muted-foreground" data-testid="follow-connecting">
      Connecting to shared session…
    </p>
  );
}

function FollowBody({ state }: { state: FollowState }) {
  if (state.status !== 'live' || !state.frame) {
    return <FollowStatusNotice state={state} />;
  }
  return (
    <div className="min-h-0 space-y-3 overflow-auto pr-1 text-sm">
      <PlainTranscript rows={state.frame.rows} testIdPrefix="follow" />
      {state.streaming && (
        <p role="status" className="text-meta text-muted-foreground" data-testid="follow-streaming-note">
          Fork privately copies messages through the last completed turn and leaves out the unfinished reply.
        </p>
      )}
      {!state.canFork && !state.forking && !state.streaming && (
        <p role="status" className="text-meta text-muted-foreground" data-testid="follow-no-completed-turns">
          Wait for a completed turn before forking privately.
        </p>
      )}
      {state.forked && (
        <p role="status" className="text-sm font-medium text-success" data-testid="follow-fork-saved">
          Private fork saved.
        </p>
      )}
      {state.actionError && (
        <Alert variant="fail" data-testid="follow-action-error">
          <AlertTitle>Action failed</AlertTitle>
          <AlertDescription>{state.actionError}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}

function FollowFooter({ state, onClose }: { state: FollowState; onClose: () => void }) {
  const busy = state.forking || state.revoking;
  const showFork = state.status === 'live' || state.status === 'offline';
  return (
    <DialogFooter className="sm:justify-between">
      <div className="flex flex-wrap items-center gap-2">
        {state.isOwner && state.status !== 'revoked' && state.status !== 'unavailable' && (
          <Button
            size="sm"
            variant="destructive"
            data-testid="follow-stop-sharing"
            disabled={busy}
            onClick={() => void state.revoke()}
          >
            {state.revoking ? 'Stopping…' : 'Stop sharing'}
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {showFork && (
          <Button
            size="sm"
            variant="outline"
            data-testid="follow-fork-privately"
            disabled={!state.canFork}
            onClick={() => void state.fork()}
          >
            <GitForkIcon />
            {state.forking ? 'Forking…' : 'Fork privately'}
          </Button>
        )}
        <Button size="sm" variant="outline" data-testid="follow-close" disabled={busy} onClick={onClose}>
          Close
        </Button>
      </div>
    </DialogFooter>
  );
}

function FollowDialogInner(props: FollowDialogProps) {
  const state = useFollowSession(props);
  const busy = state.forking || state.revoking;
  const heading = state.status === 'live' && state.frame ? state.frame.title || 'Untitled session' : 'Shared session';

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) props.onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="max-h-[90vh] grid-rows-[auto_minmax(0,1fr)_auto] gap-4 sm:max-w-xl"
        data-testid="follow-dialog"
      >
        <DialogHeader>
          <div className="flex items-center gap-2">
            <DialogTitle className="min-w-0 flex-1 truncate" data-testid="follow-title">
              {heading}
            </DialogTitle>
            {state.status === 'live' && (
              <Badge variant="secondary" data-testid="follow-readonly-badge">
                <EyeIcon />
                Read-only
              </Badge>
            )}
          </div>
          <DialogDescription>
            {state.status === 'live'
              ? 'Live plain-text view. You cannot send messages, approve requests, or open remote files.'
              : 'Read-only shared session.'}
          </DialogDescription>
        </DialogHeader>

        <FollowBody state={state} />
        <FollowFooter state={state} onClose={props.onClose} />
      </DialogContent>
    </Dialog>
  );
}

export function FollowDialog(props: FollowDialogProps) {
  return <FollowDialogInner key={props.shareId} {...props} />;
}
