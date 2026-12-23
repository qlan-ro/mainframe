import { useState } from 'react';
import { CheckIcon, CopyIcon } from 'lucide-react';
import type { CloudApi, CloudInvitation, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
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
import { formatCloudError, formatDateTime } from './cloud-errors';
import { InviteAccess } from './InviteAccess';
import { useMounted } from './use-team';

/** Cloud keeps only a hash, so `link` exists in this one answer and can't be read again. */
type CreatedInvitation = CloudInvitation & { link: string };

interface InviteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  api: CloudApi | null;
  local: { id: string; name: string };
  project: CloudProject | null;
  onPromoted: (project: CloudProject) => void;
  onCreated: () => void;
}

function useCreateLink({ api, local, project, onPromoted, onCreated }: InviteDialogProps) {
  const [promoted, setPromoted] = useState<CloudProject | null>(null);
  const [link, setLink] = useState<CreatedInvitation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mounted = useMounted();
  const target = project ?? promoted;

  async function create() {
    if (busy || !api) return;
    setBusy(true);
    setError('');
    try {
      let shared = target;
      if (!shared) {
        shared = await api.promote({ id: local.id, name: local.name });
        if (!mounted.current) return;
        setPromoted(shared);
        onPromoted(shared);
      }
      const created = await api.invite(shared.id);
      if (!mounted.current) return;
      setLink(created);
      onCreated();
    } catch (err) {
      if (mounted.current) setError(formatCloudError(err, 'Couldn’t create the link. Try again.'));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  function reset() {
    setLink(null);
    setError('');
  }

  return { target, link, busy, error, create, reset };
}

export function InviteDialog(props: InviteDialogProps) {
  const { open, onOpenChange, api, local } = props;
  const { target, link, busy, error, create, reset } = useCreateLink(props);

  function change(next: boolean) {
    if (busy) return;
    if (!next) reset();
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent className="sm:max-w-lg" data-testid="cloud-team-invite-dialog">
        <DialogHeader>
          <DialogTitle>Invite to {target?.name ?? local.name}</DialogTitle>
          <DialogDescription>
            {link ? 'Send this link directly to one person.' : 'Check what the person can see once they join.'}
          </DialogDescription>
        </DialogHeader>
        {link ? <LinkReady link={link} /> : <InviteAccess project={target ?? local} first={!target} />}
        {error && (
          <p role="alert" className="text-sm text-fail" data-testid="cloud-team-invite-error">
            {error}
          </p>
        )}
        <DialogFooter>
          {link ? (
            <Button type="button" onClick={() => change(false)} data-testid="cloud-team-invite-done">
              Done
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => change(false)}
                data-testid="cloud-team-invite-cancel"
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={busy || !api}
                onClick={() => void create()}
                data-testid="cloud-team-invite-create"
              >
                {busy ? 'Creating…' : target ? 'Create link' : 'Move to Cloud and create link'}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LinkReady({ link }: { link: CreatedInvitation }) {
  const [copy, setCopy] = useState<'idle' | 'done' | 'failed'>('idle');
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link.link);
      setCopy('done');
    } catch {
      setCopy('failed');
    }
  }
  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex min-w-0 gap-2">
        <Input
          readOnly
          aria-label="Invitation link"
          value={link.link}
          className="min-w-0 flex-1 font-mono"
          onFocus={(event) => event.target.select()}
          data-testid="cloud-team-invite-link"
        />
        <Button type="button" variant="outline" onClick={() => void copyLink()} data-testid="cloud-team-invite-copy">
          {copy === 'done' ? <CheckIcon /> : <CopyIcon />}
          {copy === 'done' ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        It works once and expires {formatDateTime(link.expiresAt)}. Copy it now. You can’t see it again after you close
        this window.
      </p>
      <p role="status" className="text-sm text-muted-foreground empty:hidden">
        {copy === 'failed' && 'Couldn’t copy. Select the link and copy it yourself.'}
      </p>
    </div>
  );
}
