import { useState, useCallback, type ReactNode } from 'react';
import { Cloud } from 'lucide-react';
import type { Project } from '@qlan-ro/mainframe-types';
import type { CloudIssue, CloudMember, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Button } from '@/components/ui/button';
import { OverviewList, OverviewSection } from '../projects/page/OverviewSection';
import { OverviewRow } from '../projects/page/OverviewRow';
import { useProjectsStore } from '@/store/projects';
import { TeamSettings, InvitationInbox, ProjectIssues } from '../cloud-team';
import { useVisitProject } from './use-visit-project';
import {
  dismissIssue,
  bindLocalProject,
  boundProject,
  hasLocalBinding,
  refreshCloud,
  useSharedWork,
} from './workspace';
import { CloudSignIn } from './CloudAccess';

function SyncStatus({ failed }: { failed: boolean }) {
  return failed ? (
    <Button data-testid="retry-cloud-sync" size="sm" variant="link" onClick={() => void refreshCloud()}>
      Couldn’t load shared work. Retry
    </Button>
  ) : (
    <p role="status" className="text-sm text-muted-foreground">
      Loading shared work…
    </p>
  );
}

export function People({ local }: { local: Project }) {
  const [login, setLogin] = useState(false);
  const close = useCallback(() => setLogin(false), []);
  const work = useSharedWork(local.id);
  if (!work)
    return (
      <div className="py-2">
        <Button size="sm" variant="outline" data-testid="project-sign-in" onClick={() => setLogin(true)}>
          <Cloud />
          Sign in to invite people
        </Button>
        {login && <CloudSignIn close={close} />}
      </div>
    );
  if (!work.snapshot) return <SyncStatus failed={work.failed} />;
  if (!work.project && hasLocalBinding(local.id))
    return (
      <p role="status" className="py-2 text-sm text-muted-foreground">
        You no longer have access to the shared project. Your local files and private sessions are still here.
      </p>
    );
  return (
    <TeamSettings
      key={work.account.profile.id}
      api={work.account.api}
      local={{ id: local.id, name: local.name }}
      project={work.project ?? null}
      onChanged={() => void refreshCloud()}
      onPromoted={(project) => {
        bindLocalProject(work.account, project, local.id);
        void refreshCloud();
      }}
    />
  );
}

export interface SharedIssueList {
  project: CloudProject;
  issues: CloudIssue[];
  members: CloudMember[];
  open: (issueId: string) => void;
  create: () => void;
}

/** Hands a shared project's issues to the list on the page, and holds the dialogs they open in. */
export function SharedIssues({
  localId,
  children,
}: {
  localId: string;
  children: (shared?: SharedIssueList) => ReactNode;
}) {
  const work = useSharedWork(localId);
  if (!work?.project || !work.snapshot) return children();
  const project = work.project;
  const issues = work.snapshot.issues.filter((i) => i.projectId === project.id);
  return (
    <ProjectIssues
      api={work.account.api}
      project={project}
      issues={issues}
      openIssueId={work.openIssue}
      onIssueClose={dismissIssue}
      onChanged={() => void refreshCloud()}
    >
      {(list) => children({ project, issues, ...list })}
    </ProjectIssues>
  );
}

export function Invitations() {
  const work = useSharedWork();
  const visit = useVisitProject();
  if (!work?.snapshot?.invitations.length) return null;
  return (
    <InvitationInbox
      api={work.account.api}
      invitations={work.snapshot.invitations}
      onChanged={() => void refreshCloud()}
      onJoined={(project) => void visit(work.account, project)}
    />
  );
}

/** Shared projects this worker has no page for yet. Once opened, they are in the sidebar. */
export function SharedProjects() {
  const work = useSharedWork();
  const visit = useVisitProject();
  const local = useProjectsStore((s) => s.projects);
  if (!work?.snapshot) return null;
  const { account, snapshot } = work;
  const unopened = snapshot.projects.filter((p) => !local.some(({ id }) => id === boundProject(account, p)));
  if (!unopened.length) return null;
  return (
    <OverviewSection title="Shared projects" testId="shared-projects">
      <OverviewList label="Shared projects" testId="shared-projects" items={unopened}>
        {(project) => (
          <OverviewRow
            key={project.membershipId}
            testId={`shared-home-${project.id}`}
            icon={<Cloud aria-hidden />}
            title={project.name}
            lanes={[{ id: 'state', text: 'Not opened on this worker yet', className: '' }]}
            onOpen={() => void visit(account, project)}
          />
        )}
      </OverviewList>
    </OverviewSection>
  );
}
