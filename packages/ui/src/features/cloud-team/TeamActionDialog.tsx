import { invitationName } from './invitation-names';
import type { CloudInvitation, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import {
  AlertDialog,
  AlertDialogAction,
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
  | { kind: 'leave' | 'delete' };

interface TeamActionDialogProps {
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
  action,
  project,
  pendingLinks,
  busy,
  error,
  onClose,
  onConfirm,
}: TeamActionDialogProps) {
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
        {error && (
          <p role="alert" className="text-sm text-fail" data-testid="cloud-team-action-error">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy} data-testid="cloud-team-action-cancel">
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            variant={action?.kind === 'transfer' ? 'default' : 'destructive'}
            disabled={busy}
            data-testid="cloud-team-action-confirm"
            onClick={(event) => {
              event.preventDefault();
              onConfirm();
            }}
          >
            {busy ? copy?.pending : copy?.confirm}
          </AlertDialogAction>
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
          'You lose access to its shared work right away. Your forks, private sessions and local files stay yours. You need a new invitation to come back.',
        confirm: 'Leave project',
        pending: 'Leaving…',
      };
    case 'delete':
      return {
        title: `Delete ${project}?`,
        description:
          'Every member loses access to this shared project and its links. Local files in connected folders stay where they are. You can’t share this project again. To share the work later, you need a new project.',
        confirm: 'Delete project',
        pending: 'Deleting…',
      };
  }
}
