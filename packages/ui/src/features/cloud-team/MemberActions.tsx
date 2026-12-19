import type { CloudMember, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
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

export type MemberActionState =
  | { kind: 'remove'; member: CloudMember }
  | { kind: 'transfer'; member: CloudMember }
  | { kind: 'leave' }
  | { kind: 'delete' };

interface MemberActionDialogProps {
  action: MemberActionState | null;
  project: CloudProject;
  busy: boolean;
  error: string;
  onClose: () => void;
  onConfirm: () => void;
}

export function MemberActionDialog({ action, project, busy, error, onClose, onConfirm }: MemberActionDialogProps) {
  const copy = action ? describeAction(action, project) : null;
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
            {copy?.blocked ? 'Close' : 'Cancel'}
          </AlertDialogCancel>
          {copy && !copy.blocked && (
            <AlertDialogAction
              variant={copy.destructive ? 'destructive' : 'default'}
              disabled={busy}
              data-testid="cloud-team-action-confirm"
              onClick={(event) => {
                event.preventDefault();
                onConfirm();
              }}
            >
              {busy ? copy.pendingLabel : copy.confirmLabel}
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function describeAction(action: MemberActionState, project: CloudProject) {
  if (action.kind === 'remove') {
    return {
      title: `Remove ${action.member.name}?`,
      description: `${action.member.name} loses access to ${project.name} right away. Open issues assigned to them are unassigned while past attribution stays intact.`,
      confirmLabel: 'Remove member',
      pendingLabel: 'Removing…',
      destructive: true,
      blocked: false,
    };
  }
  if (action.kind === 'transfer') {
    return {
      title: `Transfer ownership to ${action.member.name}?`,
      description: `You’ll stay a member of ${project.name}. ${action.member.name} will manage invitations, members, and project deletion.`,
      confirmLabel: 'Transfer ownership',
      pendingLabel: 'Transferring…',
      destructive: false,
      blocked: false,
    };
  }
  if (action.kind === 'leave') {
    if (project.role === 'owner') {
      return {
        title: `Leave ${project.name}?`,
        description: 'Transfer ownership to another member before leaving.',
        confirmLabel: 'Leave project',
        pendingLabel: 'Leaving…',
        destructive: true,
        blocked: true,
      };
    }
    return {
      title: `Leave ${project.name}?`,
      description:
        'You’ll lose access to shared issues and work in this project. Your local files and sessions stay on your device.',
      confirmLabel: 'Leave project',
      pendingLabel: 'Leaving…',
      destructive: true,
      blocked: false,
    };
  }
  return {
    title: `Delete ${project.name}?`,
    description:
      'All members lose access to this shared project and its links. Local files in connected folders stay where they are.',
    confirmLabel: 'Delete project',
    pendingLabel: 'Deleting…',
    destructive: true,
    blocked: false,
  };
}
