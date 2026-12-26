import { StateRow } from '@/features/shared/StateRow';
import { useCallback, useState, type ReactNode } from 'react';
import { Cloud } from 'lucide-react';
import type { Project } from '@qlan-ro/mainframe-types';
import type { CloudIssue, CloudMember, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Button } from '@/components/ui/button';
import { useProjectsStore } from '@/store/projects';
import { ProjectIssues, TeamSettings } from '../cloud-team';
import { useWaitingDevices } from '../device-trust';
import { keepOwnNotes, ownNotes } from '../projects/knowledge-command';
import { keepOwnMemory } from '../projects/PrivateMemory';
import { OverviewRow } from '../projects/page/OverviewRow';
import { OverviewList, OverviewSection, SectionLink } from '../projects/page/OverviewSection';
import { TabAction } from '../projects/settings/tab-action';
import { knownAs, useCopies } from '../projects/shared-copy';
import { useKnownDaemonPort } from '../sessions/runtime/daemon-port-context';
import { cloudConfigured } from './account';
import { JoinProject } from './JoinProject';
import { rememberProject, type Ended } from './known';
import { shareInstructions } from './project-knowledge';
import { SavedNotice } from './SavedNotice';
import { useVisitSharedProject } from './use-visit-shared-project';
import { useCloudView, type CloudView } from './view';
import {
  bindLocalProject,
  boundProject,
  endedBy,
  hasBinding,
  refreshCloud,
  showIssue,
  useSharedWork,
} from './workspace';
import { CloudSignIn } from './CloudAccess';

function SyncStatus({ failed }: { failed: boolean }) {
  return failed ? (
    <StateRow
      state="failed"
      message="Couldn’t load shared work"
      reason="Mainframe Cloud didn’t answer"
      onRetry={refreshCloud}
      testId="retry-cloud-sync"
    />
  ) : (
    <StateRow state="loading" message="Loading shared work…" onRetry={refreshCloud} testId="cloud-sync-loading-retry" />
  );
}

function SignInFirst({ linked }: { linked: boolean }) {
  const [login, setLogin] = useState(false);
  const close = useCallback(() => setLogin(false), []);
  return (
    <>
      <TabAction>
        <Button size="sm" data-testid="project-sign-in" onClick={() => setLogin(true)}>
          <Cloud />
          {linked ? 'Sign in…' : 'Sign in to invite people…'}
        </Button>
      </TabAction>
      <p className="text-xs text-muted-foreground">
        {linked
          ? 'Sign in to Mainframe Cloud to see who is in this project.'
          : 'Only you can see this project. Inviting someone needs a Mainframe Cloud account.'}{' '}
        Your local projects keep working either way.
      </p>
      {login && <CloudSignIn close={close} />}
    </>
  );
}

/** The Members tab of one local project, in every state of the Cloud connection. */
export function People({ local, instructions = '' }: { local: Pick<Project, 'id' | 'name'>; instructions?: string }) {
  const view = useCloudView();
  const port = useKnownDaemonPort();
  const account = view.state === 'live' ? view.account : null;
  const copies = useCopies(local.id);
  const project = 'known' in view ? knownAs(view.known, copies) : null;
  const devices = useWaitingDevices(port, account ? project?.id : undefined);
  if (view.state === 'signed-out') {
    const linked = copies.some(({ projectId, workerId }) => hasBinding(null, projectId, workerId));
    return cloudConfigured() ? <SignInFirst linked={linked} /> : null;
  }
  if (view.state === 'loading' || view.state === 'failed') return <SyncStatus failed={view.state === 'failed'} />;
  const { known } = view;
  if (!project && hasBinding(known, local.id)) return <AccessEnded how={endedBy(known, local.id)} />;
  const saved = project ? known.members[project.membershipId] : undefined;
  return (
    <div className="grid grid-cols-1 gap-3">
      {view.state === 'saved' && <SavedNotice reason={view.reason} savedAt={saved?.savedAt ?? known.savedAt} />}
      <TeamSettings
        key={known.profile.id}
        api={account?.api ?? null}
        saved={saved}
        local={{ id: local.id, name: local.name }}
        project={project}
        devices={devices}
        setup={
          account
            ? {
                instructions: instructions.trim(),
                notes: ownNotes(local.id).length,
                share: (created, text) => shareInstructions({ account, project: created }, text),
              }
            : undefined
        }
        onChanged={() => void refreshCloud()}
        onPromoted={(created) => {
          if (!account) return;
          keepOwnNotes(local.id);
          keepOwnMemory(account.profile.id, local.id);
          bindLocalProject(account, created, local.id);
          rememberProject(created);
          void refreshCloud();
        }}
      />
    </div>
  );
}

const COME_BACK = 'To come back, ask the owner for a new invitation link.';
const ENDED: Record<Ended | 'lost', { title: string; next: string }> = {
  lost: { title: 'You no longer have access to the shared project', next: COME_BACK },
  left: { title: 'You left the shared project', next: COME_BACK },
  deleted: {
    title: 'You deleted the shared project',
    next: 'This project can’t be shared again. To share the work, create a new project. It can use the same folders.',
  },
};

function AccessEnded({ how = 'lost' }: { how?: Ended | 'lost' }) {
  return (
    <div role="status" className="grid gap-1 py-2 text-sm" data-testid="cloud-access-ended">
      <p className="font-medium">{ENDED[how].title}</p>
      <p className="text-muted-foreground">
        Its tasks, artifacts and shared sessions are gone from this app. Your forks move to No project, and your private
        sessions and local files are still here. {ENDED[how].next}
      </p>
    </div>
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
