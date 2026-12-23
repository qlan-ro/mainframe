import { SharedProjects } from '../cloud/SharedWork';
import { useVisitSharedProject } from '../cloud/use-visit-shared-project';
import { cloudConfigured, useNotesOwner } from '../cloud/account';
import { useCloudView, type CloudView } from '../cloud/view';
import { useSharedWork } from '../cloud/workspace';
import { assignedIssues } from '../needs-you/needs-you';
import { useTranscriptCovered } from '../chat/thread/transcript-cover';
import { NeedsYouSection } from '../needs-you/NeedsYouSection';
import { NewsSection } from '../needs-you/NewsSection';
import { useNeedsYouOnScreen } from '../needs-you/on-screen';
import { useNeedsYou } from '../needs-you/use-needs-you';
import { useNews } from '../needs-you/use-news';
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

function missingTask(view: CloudView) {
  if (view.state === 'loading') return 'Loading…';
  if (view.state === 'live') return 'Task unavailable';
  const signedOut = view.state === 'signed-out' || (view.state === 'saved' && view.reason === 'expired');
  return signedOut && cloudConfigured() ? 'Sign in to see this task' : 'Couldn’t load this task';
}

function Plan({ accountId }: { accountId: string | null }) {
  const today = useToday(accountId);
  const work = useSharedWork();
  const view = useCloudView();
  const visit = useVisitSharedProject();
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
      <TodaySection today={today} taskOf={taskOf} missingTask={missingTask(view)} openTask={open} />
      <AssignedSection
        signIn={work || view.state === 'loading' ? undefined : view.state === 'saved' ? 'again' : 'first'}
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

/** Home: what waits for this person, the news from teammates, their day, and the latest artifacts of every project. */
export function HomeOverview({ conversation }: { conversation: string }) {
  const accountId = useNotesOwner();
  useNeedsYouOnScreen(useTranscriptCovered());
  const needs = useNeedsYou().filter(
    (item) => item.kind !== 'session' || (item.session.remoteId ?? item.session.id) !== conversation,
  );
  const news = useNews();
  return (
    <OverviewPage label="Home" testId="home-overview">
      {needs.length > 0 && <NeedsYouSection title="Needs you" items={needs} acrossProjects />}
      <NewsSection items={news} acrossProjects />
      <Plan key={JSON.stringify(accountId)} accountId={accountId} />
      <RecentArtifacts />
      <SharedProjects />
    </OverviewPage>
  );
}
