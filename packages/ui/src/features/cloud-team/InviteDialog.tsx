import { FieldMessage } from '@/components/ui/field-feedback';
import { useRef, useState } from 'react';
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
import { ExistingSetup, shareable, type ProjectSetup } from './ExistingSetup';
import { InviteAccess } from './InviteAccess';
import { useMounted } from './use-team';

import { retainInvitation } from './invitation-links';
type CreatedInvitation = CloudInvitation & { link: string };

interface InviteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  api: CloudApi | null;
  local: { id: string; name: string };
  project: CloudProject | null;
  /** What the project has from before it is shared. */
  setup?: ProjectSetup;
  onPromoted: (project: CloudProject) => void;
  onCreated: () => void;
}

function useCreateLink({ api, local, project, setup, onPromoted, onCreated }: InviteDialogProps) {
  const [promoted, setPromoted] = useState<CloudProject | null>(null);
  const [link, setLink] = useState<CreatedInvitation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [included, include] = useState(true);
  const [copied, setCopied] = useState(false);
  /** Chosen before the project moved, and not shared yet. */
  const pending = useRef('');
  const mounted = useMounted();
  const target = project ?? promoted;

  async function create() {
    if (busy || !api) return;
    setBusy(true);
    setError('');
    try {
      let shared = target;
      if (!shared) {
        pending.current = setup && included && shareable(setup) ? setup.instructions : '';
        shared = await api.promote({ id: local.id, name: local.name });
        if (!mounted.current) return;
        setPromoted(shared);
        onPromoted(shared);
      }
      if (pending.current) await setup?.share(shared, pending.current);
      pending.current = '';
      const created = await api.invite(shared.id);
      await retainInvitation(shared, created);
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
    pending.current = '';
    setLink(null);
    setCopied(false);
    setError('');
  }

  return { target, link, copied, setCopied, busy, error, included, include, create, reset };
}

interface InviteActionsProps {
  made: boolean;
  copied: boolean;
  busy: boolean;
  ready: boolean;
  action: string;
  create: () => void;
  close: () => void;
}

function InviteActions({ made, copied, busy, ready, action, create, close }: InviteActionsProps) {
  return (
    <DialogFooter>
      {made ? (
        <Button
          type="button"
          variant={copied ? 'default' : 'outline'}
          onClick={close}
          data-testid="cloud-team-invite-done"
        >
          Done
        </Button>
      ) : (
        <>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={close}
            data-testid="cloud-team-invite-cancel"
          >
            Cancel
          </Button>
          <Button
            type="button"
            busy={busy}
            disabledReason={ready ? undefined : 'Reconnect to Mainframe Cloud first'}
            onClick={create}
            data-testid="cloud-team-invite-create"
          >
            {action}
          </Button>
        </>
      )}
    </DialogFooter>
  );
}

const SEND_IT =
  'Send this link directly to one person. They need Mainframe. If the link doesn’t open it, they can paste it under “Join with a link”.';

export function InviteDialog(props: InviteDialogProps) {
  const { open, onOpenChange, api, local, setup } = props;
  const { target, link, copied, setCopied, busy, error, included, include, create, reset } = useCreateLink(props);

  function change(next: boolean) {
    if (busy) return;
    if (!next) reset();
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent
        showCloseButton={false}
        className="sm:max-w-lg"
        data-testid="cloud-team-invite-dialog"
        onInteractOutside={(event) => link && !copied && event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>Invite to {target?.name ?? local.name}</DialogTitle>
          <DialogDescription>{link ? SEND_IT : 'Check what the person can see once they join.'}</DialogDescription>
        </DialogHeader>
        {link ? (
          <LinkReady link={link} copied={copied} setCopied={setCopied} />
        ) : (
          <InviteAccess project={target ?? local} first={!target}>
            {!target && setup && <ExistingSetup setup={setup} included={included} disabled={busy} include={include} />}
          </InviteAccess>
        )}
        {error && (
          <div data-testid="cloud-team-invite-error">
            <FieldMessage error={error} />
          </div>
        )}
        <InviteActions
          made={!!link}
          copied={copied}
          busy={busy}
          ready={!!api}
          action={target ? 'Create link' : 'Move to Cloud and create link'}
          create={() => void create()}
          close={() => change(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

interface LinkReadyProps {
  link: CreatedInvitation;
  copied: boolean;
  setCopied: (copied: boolean) => void;
}

function LinkReady({ link, copied, setCopied }: LinkReadyProps) {
  const [failed, setFailed] = useState(false);
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link.link);
      setCopied(true);
      setFailed(false);
    } catch {
      setFailed(true);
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
          onCopy={() => setCopied(true)}
          data-testid="cloud-team-invite-link"
        />
        <Button
          type="button"
          variant={copied ? 'outline' : 'default'}
          onClick={() => void copyLink()}
          data-testid="cloud-team-invite-copy"
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        It works once and expires {formatDateTime(link.expiresAt)}. Send it only to the person you want to invite.
      </p>
      <p role="status" className="text-sm text-muted-foreground empty:hidden">
        {failed && !copied && 'Couldn’t copy. Select the link and copy it yourself.'}
      </p>
    </div>
  );
}
