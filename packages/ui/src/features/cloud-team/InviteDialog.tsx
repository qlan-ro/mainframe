import { useEffect, useRef, useState } from 'react';
import { CloudIcon } from 'lucide-react';
import type { CloudApi, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { InviteAccess } from './InviteAccess';
import { formatCloudError } from './cloud-errors';

interface InviteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  api: CloudApi;
  local: { id: string; name: string };
  project: CloudProject | null;
  onPromoted: (project: CloudProject) => void;
  onInvited: () => void;
}

export function InviteDialog({ open, onOpenChange, api, local, project, onPromoted, onInvited }: InviteDialogProps) {
  const [email, setEmail] = useState('');
  const [step, setStep] = useState<'form' | 'review'>('form');
  const [promoted, setPromoted] = useState<CloudProject | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const activeProject = project ?? promoted;
  const needsPromotion = activeProject === null;
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  function handleOpenChange(next: boolean) {
    if (busy) return;
    if (!next) {
      setStep('form');
      setError('');
      setEmail('');
      setPromoted(null);
    }
    onOpenChange(next);
  }

  async function confirmInvite() {
    const trimmed = email.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError('');
    let target = activeProject;
    try {
      if (!target) {
        target = await api.promote({ id: local.id, name: local.name });
        if (!mountedRef.current) return;
        setPromoted(target);
        onPromoted(target);
      }
      await api.invite(target.id, trimmed);
      if (!mountedRef.current) return;
      setEmail('');
      setStep('form');
      setPromoted(null);
      onInvited();
      onOpenChange(false);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(formatCloudError(err, 'Couldn’t send the invitation. Try again.'));
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg" data-testid="cloud-team-invite-dialog">
        <DialogHeader>
          <DialogTitle>Invite to {activeProject?.name ?? local.name}</DialogTitle>
          <DialogDescription>
            {step === 'form'
              ? 'Enter the email address of the person you want to invite.'
              : 'Check what this person can see when they join.'}
          </DialogDescription>
        </DialogHeader>
        {step === 'form' ? (
          <InviteFormStep
            email={email}
            onEmailChange={setEmail}
            needsPromotion={needsPromotion}
            busy={busy}
            error={error}
            onCancel={() => handleOpenChange(false)}
            onNext={() => {
              setError('');
              setStep('review');
            }}
          />
        ) : (
          <InviteReviewStep
            email={email.trim()}
            project={activeProject ?? local}
            needsPromotion={needsPromotion}
            promotedRetry={promoted !== null}
            busy={busy}
            error={error}
            onBack={() => {
              setError('');
              setStep('form');
            }}
            onCancel={() => handleOpenChange(false)}
            onConfirm={() => void confirmInvite()}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function InviteFormStep({
  email,
  onEmailChange,
  needsPromotion,
  busy,
  error,
  onCancel,
  onNext,
}: {
  email: string;
  onEmailChange: (value: string) => void;
  needsPromotion: boolean;
  busy: boolean;
  error: string;
  onCancel: () => void;
  onNext: () => void;
}) {
  const canContinue = email.trim().includes('@');
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (canContinue) onNext();
      }}
    >
      <Label className="grid gap-2">
        Email
        <Input
          type="email"
          value={email}
          disabled={busy}
          placeholder="teammate@example.com"
          data-testid="cloud-team-invite-email"
          onChange={(event) => onEmailChange(event.target.value)}
        />
      </Label>
      <p className="text-meta text-muted-foreground">They’ll accept with their own Mainframe Cloud account.</p>
      {error && (
        <p role="alert" className="text-sm text-fail">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={onCancel}
          data-testid="cloud-team-invite-cancel"
        >
          Cancel
        </Button>
        <Button type="submit" disabled={!canContinue || busy} data-testid="cloud-team-invite-next">
          {needsPromotion ? 'Review what’s shared' : 'Review invitation'}
        </Button>
      </DialogFooter>
    </form>
  );
}

function InviteReviewStep({
  email,
  project,
  needsPromotion,
  promotedRetry,
  busy,
  error,
  onBack,
  onCancel,
  onConfirm,
}: {
  email: string;
  project: { id: string; name: string };
  needsPromotion: boolean;
  promotedRetry: boolean;
  busy: boolean;
  error: string;
  onBack: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const confirmLabel = promotedRetry
    ? 'Retry sending invitation'
    : needsPromotion
      ? 'Move to Cloud and send invite'
      : 'Send invitation';

  return (
    <div className="grid gap-4">
      {needsPromotion && (
        <Alert>
          <CloudIcon />
          <AlertDescription>{project.name} keeps its project ID when you move it to Mainframe Cloud.</AlertDescription>
        </Alert>
      )}
      {promotedRetry && (
        <Alert>
          <CloudIcon />
          <AlertDescription>
            {project.name} is already on Mainframe Cloud. You can retry the invitation.
          </AlertDescription>
        </Alert>
      )}
      <p className="text-sm text-muted-foreground">
        Sending invitation to <span className="font-medium text-foreground">{email}</span>.
      </p>
      <InviteAccess project={project} first={needsPromotion} />
      {error && (
        <p role="alert" className="text-sm text-fail" data-testid="cloud-team-invite-error">
          {error}
        </p>
      )}
      <DialogFooter className="sm:justify-between">
        <Button type="button" variant="ghost" disabled={busy} onClick={onBack} data-testid="cloud-team-invite-back">
          Back
        </Button>
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={onCancel}
            data-testid="cloud-team-invite-cancel"
          >
            Cancel
          </Button>
          <Button type="button" disabled={busy} onClick={onConfirm} data-testid="cloud-team-invite-confirm">
            {busy ? 'Sending…' : confirmLabel}
          </Button>
        </div>
      </DialogFooter>
    </div>
  );
}
