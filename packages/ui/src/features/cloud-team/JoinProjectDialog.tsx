import { FieldMessage } from '@/components/ui/field-feedback';
import { useEffect, useEffectEvent, useState } from 'react';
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
import { Label } from '@/components/ui/label';
import { mfToast } from '@/lib/toast';
import { formatDateTime } from './cloud-errors';
import { describeLinkError } from './link-errors';
import { useMounted } from './use-team';

export interface JoinProjectDialogProps {
  api: CloudApi;
  /** A link the app was opened with. Its invitation is shown without asking for the link again. */
  link?: string;
  close: () => void;
  onJoined: (project: CloudProject) => void;
}

function useJoin({ api, link: opened = '', close, onJoined }: JoinProjectDialogProps) {
  const [url, setUrl] = useState(opened);
  const [preview, setPreview] = useState<CloudInvitation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mounted = useMounted();

  async function run(work: (link: string) => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await work(url.trim());
    } catch (err) {
      if (mounted.current) setError(describeLinkError(err, preview?.inviterName));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  const check = () =>
    run(async (link) => {
      const found = await api.previewInvitation(link);
      if (mounted.current) setPreview(found);
    });
  const checkOpened = useEffectEvent(() => void check());
  useEffect(() => {
    if (opened) checkOpened();
  }, [opened]);
  const join = () =>
    run(async (link) => {
      onJoined(await api.accept(link));
      if (mounted.current) close();
    });
  const decline = () =>
    run(async (link) => {
      await api.decline(link);
      mfToast.info(preview ? `Invitation to ${preview.projectName} declined` : 'Invitation declined');
      if (mounted.current) close();
    });

  function edit(value: string) {
    setUrl(value);
    setError('');
  }

  return { url, edit, preview, busy, error, check, join, decline };
}

function LinkField({ url, busy, error, edit }: ReturnType<typeof useJoin>) {
  return (
    <Label className="grid gap-2">
      Invitation link
      <Input
        autoComplete="off"
        spellCheck={false}
        value={url}
        disabled={busy}
        className="font-mono"
        help="It starts with mainframe://invite"
        error={error || undefined}
        onChange={(event) => edit(event.target.value)}
        data-testid="cloud-team-join-link"
      />
    </Label>
  );
}

function JoinActions({ url, preview, busy, decline, close }: ReturnType<typeof useJoin> & { close: () => void }) {
  const action = preview ? 'Join project' : 'Continue';
  return (
    <DialogFooter>
      {preview && (
        <Button
          type="button"
          variant="ghost"
          className="text-muted-foreground sm:mr-auto"
          disabled={busy}
          onClick={() => void decline()}
          data-testid="cloud-team-join-decline"
        >
          Decline
        </Button>
      )}
      <Button type="button" variant="outline" disabled={busy} onClick={close} data-testid="cloud-team-join-cancel">
        {preview ? 'Not now' : 'Cancel'}
      </Button>
      <Button
        type="submit"
        busy={busy}
        disabledReason={url.trim() ? undefined : 'Paste the invitation link first'}
        data-testid="cloud-team-join-submit"
      >
        {action}
      </Button>
    </DialogFooter>
  );
}

/** Shows who invites the person, and to which project, before anything is accepted. */
export function JoinProjectDialog(props: JoinProjectDialogProps) {
  const joining = useJoin(props);
  const { preview, busy, error, check, join } = joining;
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && props.close()}>
      <DialogContent
        showCloseButton={false}
        data-testid="cloud-team-join-dialog"
        onOpenAutoFocus={(event) => {
          // The field is busy while an opened link is checked, which would leave focus on Cancel.
          if (!props.link) return;
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{preview ? `Join ${preview.projectName}?` : 'Join a shared project'}</DialogTitle>
          <DialogDescription>
            {preview
              ? `${preview.inviterName} invites you to ${preview.projectName}.`
              : 'Paste the invitation link you received.'}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid min-w-0 gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void (preview ? join() : check());
          }}
        >
          {preview ? (
            <p className="text-sm text-muted-foreground">
              You’ll see the project’s shared work. Your private sessions, drafts and files stay private. The invitation
              expires {formatDateTime(preview.expiresAt)}. If you decline, the link stops working.
            </p>
          ) : (
            <LinkField {...joining} />
          )}
          {preview && error && (
            <div data-testid="cloud-team-join-error">
              <FieldMessage error={error} />
            </div>
          )}
          <JoinActions {...joining} close={props.close} />
        </form>
      </DialogContent>
    </Dialog>
  );
}
