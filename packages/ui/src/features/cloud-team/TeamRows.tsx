import { Input } from '@/components/ui/input';
import { useInvitationNames, nameInvitation } from './invitation-names';
import { LogOutIcon, UnlinkIcon, UserMinusIcon, UserRoundCogIcon } from 'lucide-react';
import type { CloudInvitation, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { SettingGroup } from '../settings/panes/shared/SettingGroup';
import { RowMenu, SettingRow } from '../settings/panes/shared/SettingRow';
import type { KnownMember } from '../cloud/known';
import { MemberDevices, type DeviceTrust } from '../device-trust';
import { formatDateTime } from './cloud-errors';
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
            <SettingRow label={member.name + (self ? ' (you)' : '')} testId={`cloud-team-member-${id}`}>
              <span className="shrink-0 text-xs text-muted-foreground">
                {member.role === 'owner' ? 'Owner' : 'Member'}
              </span>
              {manages && act && !self && <MemberMenu member={member} act={act} />}
              {self && act && (!manages || members.length > 1) && <LeaveProject owner={manages} act={act} />}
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

function LeaveProject({ owner, act }: { owner: boolean; act: NonNullable<Act> }) {
  if (!owner)
    return (
      <Button
        type="button"
        className="opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100"
        variant="ghost"
        size="xs"
        data-testid="cloud-team-leave"
        onClick={() => act({ kind: 'leave' })}
      >
        Leave project…
      </Button>
    );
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

export function InvitationRows({
  member,
  links,
  act,
  replace,
}: {
  member: string;
  links: readonly CloudInvitation[];
  act: Act;
  replace: (id: string) => React.ReactNode;
}) {
  const names = useInvitationNames((s) => s.names);
  if (!act || links.length === 0) return null;
  return (
    <SettingGroup title="Pending invitations">
      <p className="text-xs text-muted-foreground">
        Each link works once. If it doesn’t open, paste it under “Join with a link”.
      </p>
      {links.map((link) => {
        const expires = formatDateTime(link.expiresAt);
        const testId = `cloud-team-pending-${link.id}`;
        return (
          <SettingRow key={link.id} label="Invitation link" description={`Expires ${expires}`} testId={testId}>
            <Input
              className="max-w-40"
              aria-label="Who is it for?"
              placeholder="Who is it for?"
              data-testid={testId + '-name'}
              value={names[JSON.stringify([member, link.id])] ?? ''}
              onChange={(e) => nameInvitation(member, link.id, e.target.value)}
            />
            {replace(link.id)}
            <RowMenu label={`Manage the invitation link that expires ${expires}`} testId={`${testId}-manage`}>
              <DropdownMenuItem
                variant="destructive"
                data-testid={`cloud-team-withdraw-${link.id}`}
                onSelect={() => act({ kind: 'withdraw', link })}
              >
                <UnlinkIcon />
                Withdraw…
              </DropdownMenuItem>
            </RowMenu>
          </SettingRow>
        );
      })}
    </SettingGroup>
  );
}

export function MembershipRows({ project, act }: { project: CloudProject; act: Act }) {
  if (project.role !== 'owner') return null;
  return (
    <SettingRow
      label="Delete project"
      description="Every member loses the shared work. Local files stay where they are."
      testId="cloud-team-delete-row"
    >
      <Button
        type="button"
        variant="destructive"
        size="sm"
        disabled={!act}
        onClick={() => act?.({ kind: 'delete' })}
        data-testid="cloud-team-delete-project"
      >
        Delete…
      </Button>
    </SettingRow>
  );
}
