import { StateRow } from '@/features/shared/StateRow';
import { useState, type ReactNode } from 'react';
import type { CloudApi, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { SavedMembers } from '../cloud/known';
import type { DeviceTrust } from '../device-trust';
import { TabAction } from '../projects/settings/tab-action';
import { CopyInvitation } from './CopyInvitation';
import { TeamActionDialog } from './TeamActionDialog';
import { InvitationRows } from './InvitationRows';
import { MemberRows } from './TeamRows';
import { useRoster, useTeamAction } from './use-team';

export interface TeamSettingsProps {
  /** Null while Cloud can't be reached: `saved` is shown and nothing can change. */
  api: CloudApi | null;
  saved?: SavedMembers;
  project: CloudProject;
  /** Members' devices that this worker doesn't trust yet. */
  devices?: DeviceTrust;
  onChanged: () => void;
}

export function TeamSettings(props: TeamSettingsProps) {
  const { api, saved, project, devices, onChanged } = props;
  const [created, setCreated] = useState(0);
  return (
    <div className="grid grid-cols-1 gap-5" data-testid="cloud-team-settings">
      {project.role === 'owner' && (
        <TabAction>
          <CopyInvitation
            key={project.membershipId}
            project={project}
            api={api}
            created={() => {
              setCreated((n) => n + 1);
              onChanged();
            }}
          />
        </TabAction>
      )}
      <Team key={`${project.id}:${project.membershipId}`} {...{ api, saved, project, devices, onChanged, created }} />
    </div>
  );
}

function TeamIntro({ children }: { children: ReactNode }) {
  return <p className="text-xs text-muted-foreground">{children}</p>;
}

type TeamProps = Pick<TeamSettingsProps, 'api' | 'saved' | 'project' | 'devices' | 'onChanged'> & {
  /** Grows with each new link, to read the pending ones again. */
  created: number;
};

function Team({ api, saved, project, devices, onChanged, created }: TeamProps) {
  const { roster, reload } = useRoster(api, project, created);
  const { action, busy, error, ask, confirm } = useTeamAction(api, project, () => {
    onChanged();
    reload();
  });
  const act = api ? ask : undefined;
  const members = api ? roster.members : (saved?.list ?? []);
  return (
    <>
      <TeamIntro>
        {project.role === 'owner'
          ? 'Members can read and edit shared work. They never see your private sessions, drafts or files.'
          : 'Only the owner can invite or remove people.'}
      </TeamIntro>
      {api && <RosterStatus status={roster.status} error={roster.error} retry={reload} />}
      {!api && !saved && (
        <p className="text-sm text-muted-foreground">The member list hasn’t been opened on this device yet.</p>
      )}
      <InvitationRows
        api={api}
        project={project}
        links={roster.links}
        copies={roster.copies}
        act={ask}
        created={() => {
          reload();
          onChanged();
        }}
      />
      {members.length > 0 && (
        <MemberRows members={members} project={project} act={act} devices={api ? devices : undefined} />
      )}
      <TeamActionDialog
        members={members}
        onSelectOwner={(successor) => ask({ kind: 'leave', successor })}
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
      <div data-testid="cloud-team-loading">
        <StateRow state="loading" message="Loading members…" onRetry={retry} testId="cloud-team-loading-retry" />
      </div>
    );
  if (status !== 'error') return null;
  return (
    <div data-testid="cloud-team-load-error">
      <StateRow
        state="failed"
        message="Couldn’t load the members"
        reason={error}
        onRetry={retry}
        testId="cloud-team-retry"
      />
    </div>
  );
}
