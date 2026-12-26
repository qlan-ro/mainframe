import { RefreshCwIcon, UnlinkIcon } from 'lucide-react';
import type { CloudApi, CloudInvitation, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { FadeLabel } from '@/components/ui/fade-label';
import { Input } from '@/components/ui/input';
import { SettingGroup } from '../settings/panes/shared/SettingGroup';
import { RowMenu, SettingRow } from '../settings/panes/shared/SettingRow';
import { formatDateTime, formatShortDate } from './cloud-errors';
import { nameInvitation, useInvitationName } from './invitation-names';
import type { TeamAction } from './TeamActionDialog';
import { useInvitationCopy } from './use-invitation-copy';

interface RowProps {
  api: CloudApi;
  project: CloudProject;
  link: CloudInvitation;
  /** The link itself, on the computer that made it. */
  copy?: string;
  act: (action: TeamAction) => void;
  created: () => void;
}

function InvitationRow({ api, project, link, copy, act, created }: RowProps) {
  const invitation = useInvitationCopy(api, project, created);
  const member = project.membershipId;
  const name = useInvitationName(member, link.id);
  const expires = formatDateTime(link.expiresAt);
  const testId = `cloud-team-pending-${link.id}`;
  return (
    <SettingRow label="Invitation link" testId={testId}>
      <Input
        className="max-w-40"
        aria-label="Who is it for?"
        placeholder="Who is it for?"
        data-testid={testId + '-name'}
        value={name}
        onChange={(e) => nameInvitation(member, link.id, e.target.value)}
      />
      {copy && (
        <Button
          variant="ghost"
          size="xs"
          className="opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100"
          data-testid={'cloud-team-copy-' + link.id}
          onClick={() => void invitation.copy(copy)}
        >
          Copy link
        </Button>
      )}
      <FadeLabel className="shrink-0 text-xs text-muted-foreground" tooltip={`Expires ${expires}`}>
        {invitation.busy ? 'Replacing link…' : `Expires ${formatShortDate(link.expiresAt)}`}
      </FadeLabel>
      <RowMenu label={`Manage the invitation link that expires ${expires}`} testId={`${testId}-manage`}>
        {!copy && (
          <DropdownMenuItem
            data-testid={'cloud-team-replace-' + link.id}
            disabled={invitation.busy}
            onSelect={() => void invitation.create(link.id)}
          >
            <RefreshCwIcon />
            Replace link
          </DropdownMenuItem>
        )}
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
}

interface Props extends Omit<RowProps, 'api' | 'link' | 'copy'> {
  /** Null while Cloud can't be reached, when no link is listed. */
  api: CloudApi | null;
  links: readonly CloudInvitation[];
  copies: ReadonlyMap<string, string>;
}

export function InvitationRows({ api, links, copies, ...row }: Props) {
  if (!api || links.length === 0) return null;
  return (
    <SettingGroup title="Pending invitations">
      <p className="text-xs text-muted-foreground">
        Each link works once. A link made on another computer can’t be shown again, so replace it to get a new one. If a
        link doesn’t open, paste it under “Join with a link”.
      </p>
      {links.map((link) => (
        <InvitationRow key={link.id} api={api} link={link} copy={copies.get(link.id)} {...row} />
      ))}
    </SettingGroup>
  );
}
