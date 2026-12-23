import { Invitations, SharedProjects } from '../cloud/SharedWork';
import { useVisitProject } from '../cloud/use-visit-project';
import { useSharedWork } from '../cloud/workspace';
import { assignedIssues } from '../needs-you/needs-you';
import { NeedsYouSection } from '../needs-you/NeedsYouSection';
import { useNeedsYou } from '../needs-you/use-needs-you';
import { artifactEntries } from '../projects/page/artifact-entries';
import { ArtifactsSection } from '../projects/page/ArtifactsSection';
import { useOwnDrafts } from '../projects/page/drafts';
import { OpenArtifact } from '../projects/page/open-artifact';
import { OverviewPage } from '../projects/page/OverviewSection';
import { useSharedLibraries } from '../projects/page/shared-library';
import { useProjects } from '../sessions/use-projects';
import { AssignedSection } from './AssignedSection';
import type { Assignment } from './assignments';
import { TodaySection } from './TodaySection';
import { useToday } from './use-today';

function Plan({ work }: { work: ReturnType<typeof useSharedWork> }) {
  const today = useToday(work?.account.profile.id ?? null);
  const visit = useVisitProject();
  const snapshot = work?.snapshot;
  const onToday = new Set(today.items.flatMap((item) => (item.kind === 'assignment' ? [item.id] : [])));
  const open = ({ project, issue }: Assignment) => work && void visit(work.account, project, issue.id);
  function taskOf(id: string): Assignment | undefined {
    const issue = snapshot?.issues.find((i) => i.id === id);
    const project = snapshot?.projects.find((p) => p.id === issue?.projectId);
    return issue && project && { issue, project };
  }
  return (
    <>
      <TodaySection today={today} taskOf={taskOf} waiting={!!work && !snapshot && !work.failed} openTask={open} />
      <AssignedSection
        signedIn={!!work}
        assignments={snapshot && assignedIssues(snapshot.projects, snapshot.issues)}
        failed={!!work?.failed}
        onToday={onToday}
        open={open}
        add={(id) => {
          if (!onToday.has(id)) today.save([...today.items, { kind: 'assignment', id, done: false }]);
        }}
      />
    </>
  );
}

function RecentArtifacts() {
  const { projects } = useProjects();
  const libraries = useSharedLibraries();
  const drafts = useOwnDrafts(projects.map((p) => p.id));
  const entries = artifactEntries(libraries.libraries, drafts.drafts);
  const failed = libraries.failed || drafts.failed;
  function reload() {
    libraries.reload();
    drafts.reload();
  }
  const names = new Map([...libraries.libraries.map((l) => l.project), ...projects].map((p) => [p.id, p.name]));
  return (
    <>
      {(entries.length > 0 || failed) && (
        <ArtifactsSection
          entries={entries}
          loading={false}
          failed={failed}
          retry={reload}
          projectName={(entry) => names.get(entry.projectId) ?? ''}
        />
      )}
      <OpenArtifact onChanged={reload} />
    </>
  );
}

/** Home: what waits for this person, their day, and the latest artifacts of every project. */
export function HomeOverview({ conversation }: { conversation: string }) {
  const work = useSharedWork();
  const needs = useNeedsYou().filter(
    (item) => item.kind !== 'session' || (item.session.remoteId ?? item.session.id) !== conversation,
  );
  return (
    <OverviewPage label="Home" testId="home-overview">
      <Invitations />
      {needs.length > 0 && <NeedsYouSection title="Needs you" items={needs} acrossProjects />}
      <Plan key={JSON.stringify(work?.account.profile.id ?? null)} work={work} />
      <RecentArtifacts />
      <SharedProjects />
    </OverviewPage>
  );
}
