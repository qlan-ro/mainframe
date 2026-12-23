import { useAui } from '@assistant-ui/react';
import type { BotDirectory, Project } from '@qlan-ro/mainframe-types';
import { useDelayedVisible } from '@/lib/use-delayed-visible';
import { BranchList } from '../branch-view';
import { followShare } from '../branch-view/navigation';
import { useProjectKnowledge } from '../cloud/project-knowledge';
import { SharedIssues } from '../cloud/SharedWork';
import { InstructionNotice } from '../cloud/InstructionNotice';
import { useVisitSharedProject } from '../cloud/use-visit-shared-project';
import { useSharedWork } from '../cloud/workspace';
import { NeedsYouSection } from '../needs-you/NeedsYouSection';
import { NewsSection } from '../needs-you/NewsSection';
import { showProjectTasks } from '../tasks/show-project-tasks';
import { useTasksModal } from '../tasks/use-tasks-modal';
import type { ActivityEntry } from './page/activity';
import { ActivitySection } from './page/ActivitySection';
import { ArtifactsSection } from './page/ArtifactsSection';
import { OpenArtifact, useOpenArtifact } from './page/open-artifact';
import { FIRST_ROWS, OverviewPage, SectionLink } from './page/OverviewSection';
import { openTasks } from './page/project-tasks';
import { TasksSection } from './page/TasksSection';
import { useProjectPage } from './page/use-project-page';
import { useStartingTab } from './page/use-starting-tab';

type Page = ReturnType<typeof useProjectPage>;

function Tasks({ projectId, todos }: { projectId: string; todos: Page['todos'] }) {
  const openTodo = useTasksModal((s) => s.openEdit);
  return (
    <SharedIssues localId={projectId}>
      {(shared) => (
        <TasksSection
          loading={todos.loading}
          failed={todos.failed}
          tasks={openTasks(todos.todos, shared)}
          retry={todos.reload}
          open={({ id, ...task }) => (task.shared ? shared?.open(id) : openTodo({ projectId, todoId: id }))}
          create={shared?.create ?? (() => openTodo({ projectId, todoId: null }))}
          openAll={() => showProjectTasks(projectId)}
        />
      )}
    </SharedIssues>
  );
}

function useOpenActivity(localId: string, work: ReturnType<typeof useSharedWork>) {
  const aui = useAui();
  const visit = useVisitSharedProject();
  const openArtifact = useOpenArtifact();
  return ({ opens }: ActivityEntry) => {
    if (opens.kind === 'session') return void aui.threads.switchToThread(opens.id);
    if (opens.kind === 'share') return followShare({ localId, share: opens.share });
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
  const { needs, news, todos, issues, artifacts, activity } = useProjectPage(project.id, work, directory, conversation);
  const openArtifact = useOpenArtifact();
  const openActivity = useOpenActivity(project.id, work);
  const decided = useStartingTab(project.id, {
    found: [...todos.todos, ...(issues ?? [])].filter((t) => t.status !== 'done').length + artifacts.entries.length,
    loading: todos.loading || artifacts.loading,
    failed: todos.failed || artifacts.failed,
  });
  const slow = useDelayedVisible(!decided);
  // A project that turns out to be empty goes to Chat, so its empty sections would only flash by.
  if (!decided && !slow) return null;
  return (
    <OverviewPage label="Project overview" testId="project-overview">
      {access?.value && (
        <InstructionNotice key={access.project.membershipId} access={{ ...access, value: access.value }} />
      )}
      <NeedsYouSection title="Needs attention" items={needs} />
      <NewsSection items={news} />
      <Tasks projectId={project.id} todos={todos} />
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
      <BranchList localId={project.id} />
      <ActivitySection entries={activity} open={openActivity} />
      <OpenArtifact onChanged={artifacts.reload} />
    </OverviewPage>
  );
}
