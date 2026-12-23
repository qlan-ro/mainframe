import { useState, type ReactNode } from 'react';
import { LinkIcon } from 'lucide-react';
import type { CloudApi, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Button } from '@/components/ui/button';
import type { SavedMembers } from '../cloud/known';
import type { DeviceTrust } from '../device-trust';
import { InviteDialog } from './InviteDialog';
import { TeamActionDialog } from './TeamActionDialog';
import { InvitationRows, MemberRows, MembershipRows } from './TeamRows';
import { useRoster, useTeamAction } from './use-team';

export interface TeamSettingsProps {
  /** Null while Cloud can't be reached: `saved` is shown and nothing can change. */
  api: CloudApi | null;
  saved?: SavedMembers;
  local: { id: string; name: string };
  project: CloudProject | null;
  /** Members' devices that this worker doesn't trust yet. */
  devices?: DeviceTrust;
  onChanged: () => void;
  onPromoted: (project: CloudProject) => void;
}

export function TeamSettings({ api, saved, local, project, devices, onChanged, onPromoted }: TeamSettingsProps) {
  const [inviting, setInviting] = useState(false);
  const [created, setCreated] = useState(0);
  const invite = (
    <Button
      type="button"
      size="sm"
      disabled={!api}
      onClick={() => setInviting(true)}
      data-testid="cloud-team-invite-open"
    >
      <LinkIcon />
      Invite with a link…
    </Button>
  );
  return (
    <div className="grid grid-cols-1 gap-5 pt-2" data-testid="cloud-team-settings">
      {project ? (
        <Team
          key={`${project.id}:${project.membershipId}:${project.role}`}
          {...{ api, saved, project, devices, onChanged, invite, created }}
        />
      ) : (
        <TeamIntro action={invite}>
          {local.name} is private to you. Inviting someone moves the project to Mainframe Cloud. You review what is
          shared first.
        </TeamIntro>
      )}
      <InviteDialog
        key={local.id}
        open={inviting}
        onOpenChange={setInviting}
        api={api}
        local={local}
        project={project}
        onPromoted={onPromoted}
        onCreated={() => {
          setCreated((n) => n + 1);
          onChanged();
        }}
      />
    </div>
  );
}

function TeamIntro({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <p className="min-w-48 flex-1 text-xs text-muted-foreground">{children}</p>
      {action}
    </div>
  );
}

type TeamProps = Pick<TeamSettingsProps, 'api' | 'saved' | 'devices' | 'onChanged'> & {
  project: CloudProject;
  invite: ReactNode;
  /** Grows with each new link, to read the pending ones again. */
  created: number;
};

function Team({ api, saved, project, devices, onChanged, invite, created }: TeamProps) {
  const { roster, reload } = useRoster(api, project, created);
  const { action, busy, error, ask, confirm } = useTeamAction(api, project, () => {
    onChanged();
    reload();
  });
  const act = api ? ask : undefined;
  const members = api ? roster.members : (saved?.list ?? []);
  const owner = project.role === 'owner';
  return (
    <>
      <TeamIntro action={owner && invite}>
        {owner
          ? 'Members can read and edit shared work. They never see your private sessions, drafts or files.'
          : 'Only the owner can invite or remove people.'}
      </TeamIntro>
      {api && <RosterStatus status={roster.status} error={roster.error} retry={reload} />}
      {!api && !saved && (
        <p className="text-sm text-muted-foreground">The member list hasn’t been opened on this device yet.</p>
      )}
      {members.length > 0 && (
        <MemberRows members={members} project={project} act={act} devices={api ? devices : undefined} />
      )}
      <InvitationRows links={roster.links} act={act} />
      <MembershipRows project={project} act={act} />
      <TeamActionDialog
        action={action}
        project={project}
        pendingLinks={roster.links.length}
        busy={busy}
        error={error}
        onClose={() => ask(null)}
        onConfirm={() => void confirm()}
      />
    </>
  );
}

function RosterStatus({ status, error, retry }: { status: string; error: string; retry: () => void }) {
  if (status === 'loading')
    return (
      <p role="status" className="text-sm text-muted-foreground" data-testid="cloud-team-loading">
        Loading members…
      </p>
    );
  if (status !== 'error') return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p role="alert" className="text-sm text-fail" data-testid="cloud-team-load-error">
        {error}
      </p>
      <Button type="button" size="xs" variant="outline" onClick={retry} data-testid="cloud-team-retry">
        Retry
      </Button>
    </div>
  );
}
