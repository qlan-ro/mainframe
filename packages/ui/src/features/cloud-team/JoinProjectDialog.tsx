import { useState } from 'react';
import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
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
import { formatDateTime } from './cloud-errors';
import { describeLinkError, type InvitationLinks, type InvitationPreview } from './invitation-links';
import { useMounted } from './use-team';

export interface JoinProjectDialogProps {
  links: InvitationLinks;
  close: () => void;
  onJoined: (project: CloudProject) => void;
}

function useJoin({ links, close, onJoined }: JoinProjectDialogProps) {
  const [url, setUrl] = useState('');
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mounted = useMounted();

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError('');
    const link = url.trim();
    try {
      if (preview) {
        onJoined(await links.accept(link));
        if (mounted.current) close();
      } else {
        const found = await links.preview(link);
        if (mounted.current) setPreview(found);
      }
    } catch (err) {
      if (mounted.current) setError(describeLinkError(err, preview?.inviter));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  function edit(value: string) {
    setUrl(value);
    setError('');
  }

  return { url, edit, preview, busy, error, submit };
}

/** Shows who invites the person, and to which project, before anything is accepted. */
export function JoinProjectDialog(props: JoinProjectDialogProps) {
  const { url, edit, preview, busy, error, submit } = useJoin(props);
  const action = preview ? { idle: 'Join project', busy: 'Joining…' } : { idle: 'Continue', busy: 'Checking…' };
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && props.close()}>
      <DialogContent data-testid="cloud-team-join-dialog">
        <DialogHeader>
          <DialogTitle>{preview ? `Join ${preview.project}?` : 'Join a shared project'}</DialogTitle>
          <DialogDescription>
            {preview
              ? `${preview.inviter} invites you to ${preview.project}.`
              : 'Paste the invitation link you received.'}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid min-w-0 gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {preview ? (
            <p className="text-sm text-muted-foreground">
              You’ll see the project’s shared work. Your private sessions, drafts and files stay private. The invitation
              expires {formatDateTime(preview.expiresAt)}.
            </p>
          ) : (
            <Label className="grid gap-2">
              Invitation link
              <Input
                autoComplete="off"
                spellCheck={false}
                value={url}
                disabled={busy}
                className="font-mono"
                onChange={(event) => edit(event.target.value)}
                data-testid="cloud-team-join-link"
              />
            </Label>
          )}
          {error && (
            <p role="alert" className="text-sm text-fail" data-testid="cloud-team-join-error">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={props.close}
              data-testid="cloud-team-join-cancel"
            >
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !url.trim()} data-testid="cloud-team-join-submit">
              {busy ? action.busy : action.idle}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
