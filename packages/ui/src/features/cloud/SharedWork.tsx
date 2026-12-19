import { useState, useCallback, type ReactNode } from 'react';
import { Cloud } from 'lucide-react';
import type { Project } from '@qlan-ro/mainframe-types';
import type { CloudProject, CloudWorkspace } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Button } from '@/components/ui/button';
import { mfToast } from '@/lib/toast';
import { MyWork } from '../my-work/MyWork';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { useOpenBot } from '../projects/bot-directory';
import { TeamSettings, InvitationInbox, ProjectIssues } from '../cloud-team';
import {
  dismissIssue,
  bindLocalProject,
  hasLocalBinding,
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
  async function visit(project: CloudProject, issueId?: string) {
    if (!work) return;
    try {
      const id = await openSharedHome(work.account, project, port, issueId);
      if (id) await home(id);
    } catch (error) {
      if (!work.account.signal.aborted)
        mfToast.error('Couldn’t open shared project', {
          description: error instanceof Error ? error.message : undefined,
        });
    }
  }
  function open(id: string) {
    const item = items.find((a) => a.id === id);
    const project = work?.snapshot?.projects.find((p) => p.id === item?.projectId);
    if (project) void visit(project, id);
  }
  const inbox = work && <SharedInbox work={work} visit={visit} />;
  return (
    <MyWork accountId={work?.account.profile.id ?? null} assignments={items} openAssignment={open} inbox={inbox}>
      {children}
    </MyWork>
  );
}

function SharedInbox({
  work,
  visit,
}: {
  work: NonNullable<ReturnType<typeof useSharedWork>>;
  visit: (project: CloudProject) => Promise<void>;
}) {
  return work.snapshot ? (
    <div className="mb-4 grid gap-2">
      {work.snapshot.invitations.length > 0 && (
        <InvitationInbox
          api={work.account.api}
          invitations={work.snapshot.invitations}
          onChanged={() => void refreshCloud()}
          onJoined={(p) => void visit(p)}
        />
      )}
      {work.snapshot.projects.length > 0 && <h3 className="text-sm font-medium">Shared projects</h3>}
      {work.snapshot.projects.map((p) => (
        <Button
          size="sm"
          variant="ghost"
          className="justify-start"
          data-testid={`shared-home-${p.id}`}
          key={p.membershipId}
          onClick={() => void visit(p)}
        >
          <Cloud />
          {p.name}
        </Button>
      ))}
    </div>
  ) : (
    <SyncStatus failed={work.failed} />
  );
}
