import type { CloudInvitation, CloudMember, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatShortDate } from './cloud-errors';

export function MemberList({
  members,
  project,
  isOwner,
  onRemove,
  onTransfer,
}: {
  members: readonly CloudMember[];
  project: CloudProject;
  isOwner: boolean;
  onRemove: (member: CloudMember) => void;
  onTransfer: (member: CloudMember) => void;
}) {
  return (
    <ul aria-label="Project members" className="divide-y divide-border rounded-lg border border-border">
      {members.map((member) => {
        const isSelf = member.membershipId === project.membershipId;
        const canManage = isOwner && !isSelf;
        return (
          <li
            key={member.membershipId}
            className="flex flex-wrap items-center gap-2 px-3 py-2"
            data-testid={`cloud-team-member-${member.membershipId}`}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate text-sm font-medium">
                  {member.name}
                  {isSelf ? ' (you)' : ''}
                </span>
                <Badge variant={member.role === 'owner' ? 'secondary' : 'outline'}>
                  {member.role === 'owner' ? 'Owner' : 'Member'}
                </Badge>
              </div>
              <p className="truncate text-meta text-muted-foreground">{member.email}</p>
            </div>
            {canManage && (
              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => onTransfer(member)}
                  data-testid={`cloud-team-transfer-${member.membershipId}`}
                >
                  Make owner
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="destructive"
                  onClick={() => onRemove(member)}
                  data-testid={`cloud-team-remove-${member.membershipId}`}
                >
                  Remove
                </Button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function PendingInvitesList({
  invitations,
  revokingId,
  onRevoke,
}: {
  invitations: readonly CloudInvitation[];
  revokingId: string | null;
  onRevoke: (id: string) => void;
}) {
  return (
    <div className="grid gap-1.5">
      <h3 className="text-label font-medium text-muted-foreground">Pending invitations</h3>
      <ul aria-label="Pending invitations" className="divide-y divide-border rounded-lg border border-border">
        {invitations.map((inv) => (
          <li
            key={inv.id}
            className="flex flex-wrap items-center gap-2 px-3 py-2"
            data-testid={`cloud-team-pending-${inv.id}`}
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{inv.email}</p>
              <p className="text-meta text-muted-foreground">
                Expires {formatShortDate(inv.expiresAt)} · Can’t see anything until accepted
              </p>
            </div>
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={revokingId === inv.id}
              onClick={() => onRevoke(inv.id)}
              data-testid={`cloud-team-revoke-${inv.id}`}
            >
              {revokingId === inv.id ? 'Cancelling…' : 'Cancel invitation'}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
