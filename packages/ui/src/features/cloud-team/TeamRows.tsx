import { LogOutIcon, UserMinusIcon, UserRoundCogIcon } from 'lucide-react';
import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { SettingGroup } from '../settings/panes/shared/SettingGroup';
import { RowMenu, SettingRow } from '../settings/panes/shared/SettingRow';
import type { KnownMember } from '../cloud/known';
import { MemberDevices, type DeviceTrust } from '../device-trust';
import { memberLabel } from './cloud-errors';
import type { TeamAction } from './TeamActionDialog';

/** Without `act` the rows are read-only. */
type Act = ((action: TeamAction) => void) | undefined;

interface MemberRowsProps {
  members: readonly KnownMember[];
  project: CloudProject;
  act: Act;
  devices?: DeviceTrust;
}

export function MemberRows({ members, project, act, devices }: MemberRowsProps) {
  const manages = project.role === 'owner';
  return (
    <SettingGroup title="Members">
      {members.map((member) => {
        const id = member.membershipId;
        const self = id === project.membershipId;
        return (
          <div key={id}>
            <SettingRow label={memberLabel(member, project.membershipId)} testId={`cloud-team-member-${id}`}>
              <span className="shrink-0 text-xs text-muted-foreground">
                {member.role === 'owner' ? 'Owner' : 'Member'}
              </span>
              {manages && act && !self && <MemberMenu member={member} act={act} />}
              {self && act && (!manages || members.length > 1) && <LeaveProject act={act} />}
              {manages && (!act || (self && members.length === 1)) && <span className="w-8 shrink-0" />}
            </SettingRow>
            {devices && (
              <div className="grid gap-2 pb-3 empty:hidden">
                <MemberDevices member={member} devices={devices} />
              </div>
            )}
          </div>
        );
      })}
    </SettingGroup>
  );
}

function LeaveProject({ act }: { act: NonNullable<Act> }) {
  return (
    <RowMenu label="Manage your membership" testId="cloud-team-self">
      <DropdownMenuItem variant="destructive" data-testid="cloud-team-leave" onSelect={() => act({ kind: 'leave' })}>
        <LogOutIcon />
        Leave project…
      </DropdownMenuItem>
    </RowMenu>
  );
}

function MemberMenu({ member, act }: { member: KnownMember; act: NonNullable<Act> }) {
  const id = member.membershipId;
  return (
    <RowMenu label={`Manage ${member.name}`} testId={`cloud-team-manage-${id}`}>
      <DropdownMenuItem data-testid={`cloud-team-transfer-${id}`} onSelect={() => act({ kind: 'transfer', member })}>
        <UserRoundCogIcon />
        Make owner…
      </DropdownMenuItem>
      <DropdownMenuItem
        variant="destructive"
        data-testid={`cloud-team-remove-${id}`}
        onSelect={() => act({ kind: 'remove', member })}
      >
        <UserMinusIcon />
        Remove…
      </DropdownMenuItem>
    </RowMenu>
  );
}
