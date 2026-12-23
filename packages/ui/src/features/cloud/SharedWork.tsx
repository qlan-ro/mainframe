import { useCallback, useState, type ReactNode } from 'react';
import { Cloud } from 'lucide-react';
import type { Project } from '@qlan-ro/mainframe-types';
import type { CloudProject, CloudWorkspace } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Button } from '@/components/ui/button';
import { mfToast } from '@/lib/toast';
import { MyWork } from '../my-work/MyWork';
import { useDaemonPort, useKnownDaemonPort } from '../sessions/runtime/daemon-port-context';
import { useOpenBot } from '../projects/bot-directory';
import { ProjectIssues, TeamSettings } from '../cloud-team';
import { useWaitingDevices } from '../device-trust';
import type { Account } from './account';
import { JoinProject } from './JoinProject';
import { rememberProject } from './known';
import { SavedNotice } from './SavedNotice';
import { useCloudView } from './view';
import {
  dismissIssue,
  bindLocalProject,
  boundProject,
  hasBinding,
  openSharedHome,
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

function SignInFirst() {
  const [login, setLogin] = useState(false);
  const close = useCallback(() => setLogin(false), []);
  return (
    <div className="py-2">
      <Button size="sm" variant="outline" data-testid="project-sign-in" onClick={() => setLogin(true)}>
        <Cloud />
        Sign in to invite people
      </Button>
      {login && <CloudSignIn close={close} />}
    </div>
  );
}

/** The Members tab of one local project, in every state of the Cloud connection. */
export function People({ local }: { local: Pick<Project, 'id' | 'name'> }) {
  const view = useCloudView();
  const port = useKnownDaemonPort();
  const account = view.state === 'live' ? view.account : null;
  const shared =
    view.state === 'live' ? view.known.projects.find((p) => boundProject(view.known, p) === local.id) : null;
  const devices = useWaitingDevices(port, shared?.id);
  if (view.state === 'signed-out') return <SignInFirst />;
  if (view.state === 'loading' || view.state === 'failed') return <SyncStatus failed={view.state === 'failed'} />;
  const { known } = view;
  const project = known.projects.find((p) => boundProject(known, p) === local.id) ?? null;
  if (!project && hasBinding(known, local.id)) return <AccessEnded />;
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
        onChanged={() => void refreshCloud()}
        onPromoted={(created) => {
          if (!account) return;
          bindLocalProject(account, created, local.id);
          rememberProject(created);
          void refreshCloud();
        }}
      />
    </div>
  );
}

function AccessEnded() {
  return (
    <div role="status" className="grid gap-1 py-2 text-sm" data-testid="cloud-access-ended">
      <p className="font-medium">You no longer have access to the shared project</p>
      <p className="text-muted-foreground">
        Its issues, artifacts and shared sessions are gone from this app. Your forks, private sessions and local files
        are still here and still yours. To come back, ask the owner for a new invitation link.
      </p>
    </div>
  );
}

export function SharedIssues({ localId }: { localId: string }) {
  const work = useSharedWork(localId);
  if (!work?.project || !work.snapshot) return null;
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
    />
  );
}

function assignments(snapshot?: CloudWorkspace) {
  return (
    snapshot?.projects.flatMap((project) =>
      snapshot.issues
        .filter((i) => i.projectId === project.id && i.assigneeId === project.membershipId && i.status !== 'done')
        .map((i) => ({
          id: i.id,
          projectId: i.projectId,
          projectName: project.name,
          title: i.title,
          status: i.status,
        })),
    ) ?? []
  );
}

export function PersonalWork({ children }: { children: ReactNode }) {
  const port = useDaemonPort();
  const work = useSharedWork();
  const home = useOpenBot();
  const items = assignments(work?.snapshot);
  async function visit(account: Account, project: CloudProject, issueId?: string) {
    try {
      const id = await openSharedHome(account, project, port, issueId);
      if (id) await home(id);
    } catch (error) {
      if (!account.signal.aborted)
        mfToast.error('Couldn’t open shared project', {
          description: error instanceof Error ? error.message : undefined,
        });
    }
  }
  function open(id: string) {
    const item = items.find((a) => a.id === id);
    const project = work?.snapshot?.projects.find((p) => p.id === item?.projectId);
    if (work && project) void visit(work.account, project, id);
  }
  return (
    <MyWork
      accountId={work?.account.profile.id ?? null}
      assignments={items}
      openAssignment={open}
      inbox={<SharedInbox visit={visit} openLocal={(id) => void home(id)} />}
    >
      {children}
    </MyWork>
  );
}

interface SharedInboxProps {
  visit: (account: Account, project: CloudProject) => Promise<void>;
  openLocal: (id: string) => void;
}

function SharedInbox({ visit, openLocal }: SharedInboxProps) {
  const view = useCloudView();
  if (view.state === 'loading' || view.state === 'failed') return <SyncStatus failed={view.state === 'failed'} />;
  const known = view.state === 'signed-out' ? null : view.known;
  return (
    <div className="mb-4 grid grid-cols-1 gap-2">
      {view.state === 'saved' && <SavedNotice reason={view.reason} savedAt={view.known.savedAt} />}
      {!!known?.projects.length && <h3 className="mt-1 text-sm font-medium">Shared projects</h3>}
      {known?.projects.map((project) => {
        const localId = boundProject(known, project);
        return (
          <Button
            size="sm"
            variant="ghost"
            className="justify-start"
            data-testid={`shared-home-${project.id}`}
            key={project.membershipId}
            disabled={view.state !== 'live' && !localId}
            onClick={() => {
              if (view.state === 'live') void visit(view.account, project);
              else if (localId) openLocal(localId);
            }}
          >
            <Cloud />
            <span className="truncate">{project.name}</span>
            {view.state !== 'live' && !localId && (
              <span className="shrink-0 font-normal text-muted-foreground">Not opened on this worker yet</span>
            )}
          </Button>
        );
      })}
      <JoinProject
        disabled={view.state === 'saved' && view.reason === 'offline'}
        onJoined={(account, project) => {
          void refreshCloud();
          void visit(account, project);
        }}
      />
    </div>
  );
}
