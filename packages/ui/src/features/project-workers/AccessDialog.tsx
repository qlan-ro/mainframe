import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudWorker } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { Button, RowActions } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { SettingRow } from '../settings/panes/shared/SettingRow';

interface AccessDialogProps {
  worker: CloudWorker;
  members: readonly CloudMember[];
  membershipId: string;
  ask: (kind: 'grant' | 'revoke', member: CloudMember, anchor: HTMLElement) => void;
  close: () => void;
}

function MemberAccess({
  worker,
  member,
  self,
  ask,
}: Omit<AccessDialogProps, 'close' | 'members' | 'membershipId'> & { member: CloudMember; self: boolean }) {
  const granted = !!worker.grantedMembershipIds?.includes(member.membershipId);
  const label = granted ? 'Remove access' : 'Allow';
  const waits = 'Has access. They can start once their workspace is running on the server.';
  return (
    <SettingRow
      label={member.name + (self ? ' (you)' : '')}
      description={granted ? (self ? 'Has access' : waits) : 'No access'}
      testId={`project-workers-member-${member.membershipId}`}
    >
      {!(self && granted) && (
        <RowActions>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-label={granted ? `Remove ${member.name}’s access` : `Allow ${member.name}`}
            onClick={(event) => ask(granted ? 'revoke' : 'grant', member, event.currentTarget)}
            data-testid={`project-workers-grant-${worker.id}-${member.membershipId}`}
          >
            {label}…
          </Button>
        </RowActions>
      )}
    </SettingRow>
  );
}

export function AccessDialog({ worker, members, membershipId, ask, close }: AccessDialogProps) {
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-lg" data-testid="project-workers-access">
        <DialogHeader>
          <DialogTitle fade className="pr-8">
            Who can use {worker.name}
          </DialogTitle>
          <DialogDescription>
            {worker.projectWide
              ? 'People who join the project get access too.'
              : 'People who join the project have no access until you allow them.'}
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[50vh] divide-y divide-border overflow-auto">
          {members.map((member) => (
            <MemberAccess
              key={member.membershipId}
              worker={worker}
              member={member}
              self={member.membershipId === membershipId}
              ask={ask}
            />
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
