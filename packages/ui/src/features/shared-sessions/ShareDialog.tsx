import { FieldMessage } from '@/components/ui/field-feedback';
import { StateRow } from '@/features/shared/StateRow';
import { useState } from 'react';
import { AlertTriangleIcon } from 'lucide-react';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { MemberDevices, type DeviceTrust } from '../device-trust';
import { AudienceSection } from './ShareAudience';
import { accessSentence } from './types';
import { useShareForm, type ShareBusy, type ShareFormInput } from './use-share-form';

export interface ShareDialogProps extends ShareFormInput {
  /** The session's title, when this device knows it. */
  title?: string;
  /** What viewers see it called in their lists: null while it only has a placeholder, undefined until known. */
  listed?: string | null;
  projectName: string;
  restricted?: boolean;
  grants?: readonly string[];
  membershipId: string;
  members: readonly CloudMember[];
  /** Readers' devices that this worker doesn't trust yet. */
  devices: DeviceTrust;
  /** Whether who has access is known yet. Nothing can be chosen before it is. */
  status: 'loading' | 'ready' | 'failed';
  loadError?: string;
  onRetry: () => void;
  onClose: () => void;
}

function VisibilityNotice() {
  return (
    <div className="flex gap-2.5 rounded-md border border-warning-border bg-warning-surface p-3">
      <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
      <div className="min-w-0 space-y-1">
        <p className="font-medium">Viewers see the whole session</p>
        <p className="text-muted-foreground">
          That includes tool output and anything private already in it. New replies appear as they arrive while this
          worker is online. Viewers can’t send, approve or stop anything, or see your files. They can keep a private
          fork, even after you stop sharing.
        </p>
      </div>
    </div>
  );
}

type FormProps = ShareDialogProps & { busy: ShareBusy; setBusy: (busy: ShareBusy) => void };

function TitleNote({ listed }: Pick<ShareDialogProps, 'listed'>) {
  return (
    <p className="text-meta text-muted-foreground" data-testid="share-title-note">
      {listed === null
        ? 'This session has no title of its own yet, so viewers see “Shared session” in their lists. Rename it to give it one. Words from your messages are never used.'
        : 'Only viewers see the session’s title in their lists. Mainframe Cloud keeps the title until you stop sharing, but never its messages.'}
    </p>
  );
}

const READERS = {
  label: 'Who can read this session',
  testId: 'share-audience',
  project: { title: 'Whole project', detail: 'Every member, including people who join later.' },
  selected: { title: 'Selected members', detail: 'Only the people you choose.' },
  empty: 'Nobody else is in this project yet.',
};

interface ShareActionsProps {
  form: ReturnType<typeof useShareForm>;
  busy: ShareBusy;
  onClose: () => void;
}

function ShareActions({ form, busy, onClose }: ShareActionsProps) {
  const { current } = form;
  return (
    <DialogFooter>
      {current && (
        <Button
          size="sm"
          variant="destructive"
          className="sm:mr-auto"
          data-testid="share-stop"
          busy={busy === 'stop'}
          disabled={busy !== null}
          onClick={form.stop}
        >
          Stop sharing
        </Button>
      )}
      <Button size="sm" variant="outline" data-testid="share-cancel" disabled={busy !== null} onClick={onClose}>
        Cancel
      </Button>
      <Button
        size="sm"
        data-testid="share-submit"
        busy={busy === 'save'}
        disabled={busy !== null}
        disabledReason={form.canSave || busy ? undefined : current ? 'Nothing changed' : 'Choose who can open it first'}
        onClick={form.save}
      >
        {form.error ? 'Try again' : current ? 'Save' : 'Share'}
      </Button>
    </DialogFooter>
  );
}

function ShareForm({ busy, setBusy, ...props }: FormProps) {
  const form = useShareForm(props, busy, setBusy);
  const others = props.members.filter((member) => member.membershipId !== props.membershipId);
  const excluded = others.filter(
    (m) =>
      props.restricted &&
      props.grants &&
      !props.grants.includes(m.membershipId) &&
      !form.selected.includes(m.membershipId),
  );
  const project = props.restricted
    ? { title: 'Project members with access', detail: 'Only members with access to this server can read the session.' }
    : READERS.project;
  const { current } = form;
  return (
    <>
      <div className="-mx-1 min-h-0 space-y-4 overflow-auto px-1">
        <DialogDescription data-testid="share-access">
          {accessSentence(current, props.members, props.projectName, props.restricted)}
        </DialogDescription>
        {!current && <VisibilityNotice />}
        {current &&
          others.map((member) => <MemberDevices key={member.membershipId} member={member} devices={props.devices} />)}
        <AudienceSection
          {...READERS}
          mode={form.mode}
          project={project}
          empty={excluded.length ? 'No other member has access to this server.' : READERS.empty}
          members={others.filter((m) => !excluded.includes(m))}
          selectedIds={form.selected}
          disabled={busy !== null}
          onModeChange={form.setMode}
          onToggle={form.toggle}
        />
        {form.mode === 'selected' &&
          excluded.map((m) => (
            <p key={m.membershipId} className="text-meta text-muted-foreground">
              {m.name} needs access to this server.
            </p>
          ))}
        <TitleNote listed={props.listed} />
        {form.error && (
          <div data-testid="share-error">
            <FieldMessage error={form.error} />
          </div>
        )}
      </div>
      <ShareActions form={form} busy={busy} onClose={props.onClose} />
    </>
  );
}

function Waiting({ status, loadError, onRetry }: ShareDialogProps) {
  if (status === 'loading')
    return (
      <DialogDescription asChild>
        <div data-testid="share-loading">
          <StateRow state="loading" message="Loading who has access…" onRetry={onRetry} testId="share-loading-retry" />
        </div>
      </DialogDescription>
    );
  return (
    <div data-testid="share-load-error">
      <StateRow
        state="failed"
        message="Couldn’t load who has access"
        reason={loadError || 'Mainframe Cloud didn’t answer'}
        onRetry={onRetry}
        testId="share-load-retry"
      />
    </div>
  );
}

export function ShareDialog(props: ShareDialogProps) {
  const [busy, setBusy] = useState<ShareBusy>(null);
  const ready = props.status === 'ready';
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && props.onClose()}>
      <DialogContent
        showCloseButton={!ready}
        className={cn('max-h-[90vh] gap-4 sm:max-w-lg', ready && 'grid-rows-[auto_minmax(0,1fr)_auto]')}
        data-testid="share-dialog"
        {...(props.status === 'failed' && { 'aria-describedby': undefined })}
      >
        <DialogHeader className="pr-8">
          <DialogTitle fade>{props.title ? `Share “${props.title}”` : 'Share session'}</DialogTitle>
        </DialogHeader>
        {ready ? <ShareForm {...props} busy={busy} setBusy={setBusy} /> : <Waiting {...props} />}
      </DialogContent>
    </Dialog>
  );
}
