import { useEffect } from 'react';
import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { ProjectIssues } from '../../cloud-team';
import { IssueCreateDialog } from '../../cloud-team/IssueCreateDialog';
import type { Account } from '../../cloud/account';
import { useKnownCloud } from '../../cloud/known';
import { refreshCloud, useSharedWork } from '../../cloud/workspace';
import { useSharedLibraries } from '../../projects/page/shared-library';
import { useTasksModal } from '../use-tasks-modal';
import { KeptForm } from '../../shared/KeptForm';
import type { SharedTask } from './use-shared-tasks';

interface OpenProps {
  account: Account;
  task: SharedTask;
  close: () => void;
}

function OpenSharedTask({ account, task, close }: OpenProps) {
  const issues = useSharedWork()?.open?.issues.filter((i) => i.projectId === task.project.id) ?? [];
  return (
    <ProjectIssues
      api={account.api}
      project={task.project}
      issues={issues}
      openIssueId={task.issue.id}
      onIssueClose={close}
      onChanged={() => void refreshCloud()}
    />
  );
}

interface NewProps {
  account: Account;
  project: CloudProject;
  close: () => void;
}

function NewSharedTask({ account, project, close }: NewProps) {
  const { libraries } = useSharedLibraries();
  const saved = useKnownCloud((s) => s.known?.members[project.membershipId]?.list);
  return (
    <KeptForm open onOpen={() => undefined} onClose={close}>
      {(closeForm) => (
        <IssueCreateDialog
          open
          onOpenChange={(open) => !open && closeForm()}
          api={account.api}
          project={project}
          members={libraries.find((l) => l.project.id === project.id)?.members ?? saved ?? []}
          onCreated={() => void refreshCloud()}
        />
      )}
    </KeptForm>
  );
}

/** The shared task `useTasksModal` opens, or the form for a new one. */
export function SharedTaskDialog() {
  const target = useTasksModal((s) => s.shared);
  const close = useTasksModal((s) => s.closeShared);
  const work = useSharedWork();
  const account = work?.account;
  const membershipId = target && ('task' in target ? target.task.project : target.newIn).membershipId;
  const ended = !!target && !work?.open?.projects.some((p) => p.membershipId === membershipId);
  useEffect(() => {
    if (ended) close();
  }, [ended, close]);
  if (!target || !account || ended) return null;
  return 'task' in target ? (
    <OpenSharedTask account={account} task={target.task} close={close} />
  ) : (
    <NewSharedTask account={account} project={target.newIn} close={close} />
  );
}
