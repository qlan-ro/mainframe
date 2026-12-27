import { StateRow } from '@/features/shared/StateRow';
import { useState, type ReactNode } from 'react';
import { Cloud } from 'lucide-react';
import type { CloudIssue, CloudMember, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { useProjectsStore } from '@/store/projects';
import { ProjectIssues } from '../cloud-team';
import { OverviewRow } from '../projects/page/OverviewRow';
import { OverviewList, OverviewSection, SectionLink } from '../projects/page/OverviewSection';
import { cloudConfigured } from './account';
import { JoinProject } from './JoinProject';
import { useVisitSharedProject } from './use-visit-shared-project';
import { useCloudView, type CloudView } from './view';
import { boundProject, refreshCloud, showIssue, useSharedWork } from './workspace';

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
  if (!work?.openProject || !work.open) return children();
  const project = work.openProject;
  const issues = work.open.issues.filter((i) => i.projectId === project.id);
  return (
    <ProjectIssues
      api={work.account.api}
      project={project}
      issues={issues}
      openIssueId={work.openIssue}
      onIssueClose={() => showIssue()}
      onChanged={() => void refreshCloud()}
    >
      {(list) => children(work.project && { project, issues, ...list })}
    </ProjectIssues>
  );
}

function unopenedState(view: CloudView) {
  if (view.state !== 'saved') return 'Not set up here';
  if (!cloudConfigured()) return 'Not available in this build';
  return view.reason === 'expired' ? 'Sign in again to open it' : 'Opens when Mainframe Cloud is reachable';
}

/** Shared projects this worker has no page for yet. Once opened, they are in the sidebar. */
export function SharedProjects() {
  const view = useCloudView();
  const visit = useVisitSharedProject();
  const [joining, setJoining] = useState(false);
  const local = useProjectsStore((s) => s.projects);
  const known = 'known' in view ? view.known : undefined;
  const unopened = (known?.projects ?? []).filter(
    (p) => !local.some(({ id }) => known && id === boundProject(known, p)),
  );
  const account = view.state === 'live' ? view.account : undefined;
  const failed = view.state === 'failed';
  return (
    <>
      {(unopened.length > 0 || failed) && (
        <OverviewSection
          title="Shared projects"
          testId="shared-projects"
          action={
            cloudConfigured() && (
              <SectionLink
                disabledReason={view.state === 'saved' && view.reason === 'offline' ? 'You are offline' : undefined}
                testId="cloud-join-open"
                onClick={() => setJoining(true)}
              >
                Join with a link…
              </SectionLink>
            )
          }
        >
          {failed && (
            <StateRow
              state="failed"
              message="Couldn’t load your shared projects"
              reason="Mainframe Cloud didn’t answer"
              onRetry={refreshCloud}
              testId="shared-projects-retry"
            />
          )}
          <OverviewList label="Shared projects" testId="shared-projects" items={unopened}>
            {(project) => (
              <OverviewRow
                key={project.membershipId}
                testId={`shared-home-${project.id}`}
                icon={<Cloud aria-hidden />}
                title={project.name}
                lanes={[{ id: 'state', text: unopenedState(view), className: '' }]}
                onOpen={account && (() => void visit(account, project))}
              />
            )}
          </OverviewList>
        </OverviewSection>
      )}
      {joining && <JoinProject close={() => setJoining(false)} />}
    </>
  );
}
