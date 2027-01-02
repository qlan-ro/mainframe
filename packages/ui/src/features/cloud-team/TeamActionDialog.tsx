import { Button } from '@/components/ui/button';
import { FieldMessage } from '@/components/ui/field-feedback';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { invitationName } from './invitation-names';
import type { CloudInvitation, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import type { KnownMember } from '../cloud/known';

export type TeamAction =
  | { kind: 'remove' | 'transfer'; member: KnownMember }
  | { kind: 'withdraw'; link: CloudInvitation }
  | { kind: 'leave'; successor?: KnownMember; transferred?: boolean }
  | { kind: 'delete' };

interface TeamActionDialogProps {
  members: readonly KnownMember[];
  onSelectOwner: (member: KnownMember) => void;
  action: TeamAction | null;
  project: CloudProject;
  /** Links still waiting to be used, which Cloud withdraws when a member is removed. */
  pendingLinks: number;
  busy: boolean;
  error: string;
  onClose: () => void;
  onConfirm: () => void;
}

export function TeamActionDialog({
  members,
  onSelectOwner,
  action,
  project,
  pendingLinks,
  busy,
  error,
  onClose,
  onConfirm,
}: TeamActionDialogProps) {
  const leave = action?.kind === 'leave' ? action : null;
  const chooseOwner = leave && !leave.transferred && project.role === 'owner';
  const copy = action
    ? describeAction(
        action,
        project.name,
        pendingLinks,
        action.kind === 'withdraw' ? invitationName(project.membershipId, action.link.id) : '',
      )
    : null;
  return (
    <AlertDialog open={action !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <AlertDialogContent data-testid="cloud-team-action-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{copy?.title}</AlertDialogTitle>
          <AlertDialogDescription>{copy?.description}</AlertDialogDescription>
        </AlertDialogHeader>
        {chooseOwner && (
          <div className="grid gap-1.5">
            <Label htmlFor="cloud-team-successor">New owner</Label>
            <Select
              value={leave.successor?.membershipId ?? ''}
              disabled={busy}
              onValueChange={(id) => {
                const owner = members.find((m) => m.membershipId === id);
                if (owner) onSelectOwner(owner);
              }}
            >
              <SelectTrigger id="cloud-team-successor" className="w-full" data-testid="cloud-team-successor">
                <SelectValue placeholder="Choose a member" />
              </SelectTrigger>
              <SelectContent>
                {members
                  .filter((m) => m.membershipId !== project.membershipId)
                  .map((m) => (
                    <SelectItem key={m.membershipId} value={m.membershipId}>
                      {m.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
            {leave.successor && (
              <FieldMessage help={`${leave.successor.name} will manage members, invitations and deletion.`} />
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-fail" data-testid="cloud-team-action-error">
            {leave?.transferred && `${leave.successor?.name} now owns ${project.name}. You’re still a member. `}
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy} data-testid="cloud-team-action-cancel">
            {leave?.transferred ? 'Stay a member' : 'Cancel'}
          </AlertDialogCancel>
          <Button
            variant={action?.kind === 'transfer' ? 'default' : 'destructive'}
            busy={busy}
            disabledReason={chooseOwner && !leave.successor ? 'Choose the new owner first' : undefined}
            data-testid="cloud-team-action-confirm"
            onClick={onConfirm}
          >
            {busy
              ? copy?.pending
              : chooseOwner
                ? 'Make owner and leave'
                : leave?.transferred
                  ? 'Retry leaving'
                  : copy?.confirm}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function describeAction(action: TeamAction, project: string, pendingLinks: number, recipient: string) {
  switch (action.kind) {
    case 'remove': {
      const { name } = action.member;
      const links =
        pendingLinks > 0 ? ' All pending invitation links stop working, so you’ll need to create new ones.' : '';
      return {
        title: `Remove ${name}?`,
        description: `${name} loses access to ${project} right away, including sessions shared with them. Tasks assigned to them become unassigned. Forks they made stay theirs.${links}`,
        confirm: 'Remove member',
        pending: 'Removing…',
      };
    }
    case 'transfer': {
      const { name } = action.member;
      return {
        title: `Make ${name} the owner?`,
        description: `${name} will manage members, invitations and deletion of ${project}. You stay a member.`,
        confirm: 'Make owner',
        pending: 'Transferring…',
      };
    }
    case 'withdraw':
      return {
        title: recipient ? 'Withdraw the invitation for ' + recipient + '?' : 'Withdraw this invitation?',
        description: `The link stops working. You can create a new one for ${project} at any time.`,
        confirm: 'Withdraw link',
        pending: 'Withdrawing…',
      };
    case 'leave':
      return {
        title: `Leave ${project}?`,
        description:
          'You lose access to private drafts made from published artifacts and to shared work. Copy your edits first. Your forks, private sessions and local files stay yours. You need a new invitation to come back.',
        confirm: 'Leave project',
        pending: 'Leaving…',
      };
    case 'delete':
      return {
        title: `Delete ${project}?`,
        description:
          'All members lose access to private drafts made from published artifacts, the shared project and its links. Copy your edits first. Files in connected folders stay where they are. You can’t share this project again. To share the work later, you need a new project.',
        confirm: 'Delete project',
        pending: 'Deleting…',
      };
  }
}
