import type { CloudApi, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Button } from '@/components/ui/button';
import { useCloudView } from '../cloud/view';
import { refreshCloud } from '../cloud/workspace';
import { knownAs, useCopies } from '../projects/shared-copy';
import { SettingRow } from '../settings/panes/shared/SettingRow';
import { TeamActionDialog } from './TeamActionDialog';
import { useTeamAction } from './use-team';

export function DeleteSharedProject({ localId }: { localId: string }) {
  const view = useCloudView();
  const copies = useCopies(localId);
  const project = 'known' in view ? knownAs(view.known, copies) : null;
  if (project?.role !== 'owner') return null;
  return (
    <DeleteRow key={project.membershipId} project={project} api={view.state === 'live' ? view.account.api : null} />
  );
}

export function DeleteRow({ project, api }: { project: CloudProject; api: CloudApi | null }) {
  const { action, busy, error, ask, confirm } = useTeamAction(api, project, () => void refreshCloud());
  return (
    <>
      <SettingRow
        label="Delete project"
        description="Every member loses the shared work. Local files stay where they are."
        testId="cloud-team-delete-row"
      >
        <Button
          type="button"
          variant="destructive"
          disabledReason={api ? undefined : 'Reconnect to Mainframe Cloud first'}
          onClick={() => ask({ kind: 'delete' })}
          data-testid="cloud-team-delete-project"
        >
          Delete…
        </Button>
      </SettingRow>
      <TeamActionDialog
        action={action}
        project={project}
        error={error}
        busy={busy}
        pendingLinks={0}
        members={[]}
        onSelectOwner={() => {}}
        onClose={() => ask(null)}
        onConfirm={() => void confirm()}
      />
    </>
  );
}
