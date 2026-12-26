import { StateRow } from '../shared/StateRow';
import type { BotDirectory, Project } from '@qlan-ro/mainframe-types';
import { useDelayedVisible } from '@/lib/use-delayed-visible';
import { IssueSession } from '../tasks/shared/IssueSession';
import { PersonalSession } from '../tasks/PersonalSession';
import { sessionStatus } from '../sessions/view-model/session-status';
import { useUnreadStore } from '@/store/unread-store';
import { useProjectKnowledge } from '../cloud/project-knowledge';
import { SharedIssues } from '../cloud/SharedWork';
import { InstructionNotice } from '../cloud/InstructionNotice';
import { useVisitSharedProject } from '../cloud/use-visit-shared-project';
import { useSharedWork } from '../cloud/workspace';
import { NeedsYouSection } from '../needs-you/NeedsYouSection';
import { NewForYouSection } from '../needs-you/NewsSection';
import { showProjectTasks } from '../tasks/show-project-tasks';
import { useTasksModal } from '../tasks/use-tasks-modal';
import type { ActivityEntry } from './page/activity';
import { ActivitySection } from './page/ActivitySection';
import { ArtifactsSection } from './page/ArtifactsSection';
import { OpenArtifact, useOpenArtifact } from './page/open-artifact';
import { FIRST_ROWS, OverviewPage, SectionLink } from './page/OverviewSection';
import { openTasks } from './page/project-tasks';
import { SessionRows, useProjectSessionGroups } from './page/SessionRows';
import { TasksSection } from './page/TasksSection';
import { useProjectPage } from './page/use-project-page';
import { useStartingTab } from './page/use-starting-tab';

type Page = ReturnType<typeof useProjectPage>;

function NewForYou({ page, finished }: { page: Page; finished: Page['sessions'] }) {
  const { news, shareFailure } = page;
  return (
    <NewForYouSection items={news}>
      {(shareFailure || finished.length > 0) && (
        <>
          {shareFailure && (
            <StateRow
              state="failed"
              message="Couldn’t load shared sessions"
              reason={shareFailure.reason}
              onRetry={shareFailure.retry}
              testId="project-sharing-retry"
            />
          )}
          <SessionRows sessions={finished} finished />
        </>
      )}
    </NewForYouSection>
  );
}

function Tasks({ projectId, page }: { projectId: string; page: Page }) {
  const { todos, sessions } = page;
  const openTodo = useTasksModal((s) => s.openEdit);
  const { running, finished } = useProjectSessionGroups(sessions);
  return (
    <SharedIssues localId={projectId}>
      {(shared) => {
        const tasks = openTasks(todos.todos, shared);
        const section = (working: boolean) => (
          <TasksSection
            working={working}
            loading={!working && todos.loading}
            failed={!working && todos.failed}
            tasks={tasks.filter((t) => (t.status === 'in_progress') === working)}
            retry={todos.reload}
            open={({ id, ...task }) => (task.shared ? shared?.open(id) : openTodo({ projectId, todoId: id }))}
            create={shared?.create ?? (() => openTodo({ projectId, todoId: null }))}
            openAll={() => showProjectTasks(projectId)}
            actionFor={(task) => {
              const issue = shared?.issues.find((i) => i.id === task.id);
              const todo = todos.todos.find((t) => t.id === task.id);
              return task.shared
                ? shared && issue && <IssueSession project={shared.project} issue={issue} />
                : todo && <PersonalSession todo={todo} />;
            }}
          >
            {working && <SessionRows sessions={running} />}
          </TasksSection>
        );
        return (
          <>
            {(running.length > 0 || tasks.some((t) => t.status === 'in_progress')) && section(true)}
            <NewForYou page={page} finished={finished} />
            {section(false)}
          </>
        );
      }}
    </SharedIssues>
  );
}

function useOpenActivity(work: ReturnType<typeof useSharedWork>) {
  const visit = useVisitSharedProject();
  const openArtifact = useOpenArtifact();
  return ({ opens }: ActivityEntry) => {
    if (!work?.project) return;
    if (opens.kind === 'issue') return void visit(work.account, work.project, opens.id);
    const { artifactId, version } = opens;
    void openArtifact({ shared: work.project, initialVersion: { artifactId, version } });
  };
}

interface Props {
  project: Project;
  directory: BotDirectory;
  conversation: string;
}

export function ProjectOverview({ project, directory, conversation }: Props) {
  const work = useSharedWork(project.id);
  const access = useProjectKnowledge(work);
  const page = useProjectPage(project.id, work, directory, conversation);
  const { needs, todos, issues, artifacts, activity } = page;
  const openArtifact = useOpenArtifact();
  const openActivity = useOpenActivity(work);
  const unread = useUnreadStore((s) => s.unread);
  const attention = page.sessions.some(
    (s) => s.custom.failedAt || sessionStatus(s.custom) === 'running' || unread.has(s.remoteId ?? s.id),
  );
  const decided = useStartingTab(project.id, {
    found:
      [...todos.todos, ...(issues ?? [])].filter((t) => t.status !== 'done').length +
      artifacts.entries.length +
      needs.length +
      page.news.length +
      Number(attention),
    loading: todos.loading || artifacts.loading,
    failed: todos.failed || artifacts.failed || !!page.shareFailure,
  });
  const slow = useDelayedVisible(!decided);
  // A project that turns out to be empty goes to Chat, so its empty sections would only flash by.
  if (!decided && !slow) return null;
  return (
    <OverviewPage label="Project overview" testId="project-overview">
      {access?.value && (
        <InstructionNotice key={access.project.membershipId} access={{ ...access, value: access.value }} />
      )}
      <NeedsYouSection items={needs} />
      <Tasks projectId={project.id} page={page} />
      <ArtifactsSection
        entries={artifacts.entries.slice(0, FIRST_ROWS)}
        loading={artifacts.loading}
        failed={artifacts.failed}
        retry={artifacts.reload}
        action={
          <SectionLink testId="project-library" onClick={() => void openArtifact({ projectId: project.id })}>
            All artifacts
          </SectionLink>
        }
      />
      <ActivitySection entries={activity} open={openActivity} />
      <OpenArtifact onChanged={artifacts.reload} />
    </OverviewPage>
  );
}
