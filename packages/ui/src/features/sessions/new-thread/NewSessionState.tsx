import { FadeLabel } from '@/components/ui/fade-label';
import { StateRow } from '@/features/shared/StateRow';
import { cn } from '@/lib/utils';
import { inProjectWorkspace } from '@/lib/daemon/workspace';
import { useNow } from '@/lib/use-now';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { Check, CornerDownLeft } from 'lucide-react';
import { ChecklistIcon } from '@/components/ui/glyphs';
import { showProjectTasks } from '@/features/tasks/show-project-tasks';
import { focusVisibleComposer } from '@/features/chat/composer/focus-composer';

import { draftEnvironment } from '@/features/chat/composer/strips/draft-environment';
import { useProjectBranch } from '@/features/chat/composer/strips/project-branches';
import { useSideAwareThreadId } from '@/features/side-chat/side-chat-scope';
import { useDaemonPort } from '../runtime/daemon-port-context';
import { patchDraftConfig, useDraftConfig, type DraftCfg } from '../runtime/draft-config';
import { useShownProjects } from '../sidebar/use-shown-projects';
import { useProjects } from '../use-projects';
import { formatCompactTime } from '../compact-time';
import { ProjectAvatar } from '../ProjectAvatar';
import { useProjectColors } from '../sidebar/project-color';
import { RunOnPanel } from '../run-on/RunOnPanel';
import { useRunOnHandoff } from '../run-on/run-on-handoff';
import { useSelectDraftProject } from './use-select-draft-project';
import { useThreadItems } from '../runtime/use-thread-items';
import { listedThreadItemsToSessionItems } from '../view-model/task-chats';
import { sortProjectsByRecentActivity } from '../view-model/project-activity';
import { useTaskOffers } from './use-task-offers';
import { WELCOME_NOTE, WELCOME_ROW, WELCOME_TEXT, WelcomeGroup, WelcomeHead, WelcomeMark } from './welcome-parts';

const Code = ({ children }: { children: string }) => (
  <code className="font-mono text-meta/4.5 text-ink-secondary wrap-anywhere">{children}</code>
);

function detachedFolder(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/** Where the session will run, as the branch picker has it. */
function Where({ draft, branch }: { draft: DraftCfg; branch: string | null | undefined }) {
  const env = draftEnvironment(draft);
  const worker = getActiveDaemon();
  const checkout = worker.kind === 'remote' ? worker.label : 'This Mac';
  switch (env.kind) {
    case 'temporary':
      return 'Temporary session, deleted when closed';
    case 'new-worktree':
      return (
        <>
          New worktree from <Code>{env.base}</Code>
        </>
      );
    case 'worktree':
      return (
        <>
          Worktree <Code>{env.branch === 'detached' ? detachedFolder(env.path) : env.branch}</Code>
        </>
      );
    case 'local':
      return branch ? (
        <>
          {checkout} on <Code>{branch}</Code>
        </>
      ) : (
        checkout
      );
  }
}

function StartFromTask({ projectId }: { projectId: string }) {
  const threadId = useSideAwareThreadId();
  const selected = useDraftConfig(threadId)?.taskKey;
  const { tasks, state, reload, count } = useTaskOffers(projectId);
  if (!count && state === 'ready') return null;
  const daemonId = getActiveDaemon().id;
  const start = (task: (typeof tasks)[number]) => {
    if (!threadId || getActiveDaemon().id !== daemonId) return;
    const taskKey = task.key;
    patchDraftConfig(threadId, selected === taskKey ? { task: undefined, taskKey: undefined } : { taskKey, task });
    focusVisibleComposer();
  };
  return (
    <WelcomeGroup
      label="Start from a project task"
      testId="sessions-welcome-tasks"
      action={
        count > tasks.length && (
          <button
            type="button"
            data-testid="sessions-welcome-tasks-all"
            className="shrink-0 rounded-sm text-ink-secondary hover:text-foreground focus-visible:focus-line"
            onClick={() => showProjectTasks(projectId)}
          >
            All {count} open
          </button>
        )
      }
    >
      {state !== 'ready' && (
        <div className={WELCOME_TEXT}>
          {state === 'loading' ? (
            <StateRow
              state="loading"
              message="Loading project tasks…"
              onRetry={reload}
              testId="sessions-welcome-tasks-retry"
            />
          ) : (
            <StateRow
              state="failed"
              message="Couldn’t load project tasks"
              reason="The worker didn’t answer"
              onRetry={reload}
              testId="sessions-welcome-tasks-retry"
            />
          )}
        </div>
      )}
      {tasks.map((todo) => (
        <button
          key={todo.key}
          type="button"
          data-testid={`sessions-welcome-task-${todo.id}`}
          className={WELCOME_ROW}
          aria-pressed={selected === todo.key}
          onClick={() => start(todo)}
        >
          <WelcomeMark>
            <ChecklistIcon />
          </WelcomeMark>
          <FadeLabel className="flex-1">{todo.title}</FadeLabel>
          <FadeLabel className={WELCOME_NOTE}>{todo.label}</FadeLabel>
          {selected === todo.key ? (
            <Check aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          ) : (
            <CornerDownLeft
              aria-hidden
              className="hidden size-3 shrink-0 text-muted-foreground group-hover/row:block group-focus-visible/row:block"
            />
          )}
        </button>
      ))}
    </WelcomeGroup>
  );
}

function ProjectState({ projectId, draft }: { projectId: string; draft: DraftCfg }) {
  const projects = useShownProjects(useProjects().projects);
  const project = projects.find((p) => p.id === projectId);
  const selectedFolder = draft.boundProjectPath;
  const actualFolder = selectedFolder ?? project?.path;
  const { branch } = useProjectBranch(useDaemonPort(), projectId, actualFolder, selectedFolder);
  return (
    <>
      <WelcomeHead project={project?.name}>
        <Where draft={draft} branch={branch} />
      </WelcomeHead>
      {!inProjectWorkspace() && <StartFromTask projectId={projectId} />}
    </>
  );
}

function RecentProjects() {
  const select = useSelectDraftProject();
  const projects = useShownProjects(useProjects().projects);
  const colorOf = useProjectColors();
  const sessions = listedThreadItemsToSessionItems(useThreadItems());
  const recent = sortProjectsByRecentActivity(projects, sessions).slice(0, 5);
  const now = useNow();
  const usedAt = (id: string) =>
    Math.max(0, ...sessions.filter((s) => s.custom.projectId === id).map((s) => s.custom.updatedAt));
  return (
    <WelcomeGroup label="Recent projects" hideLabel testId="sessions-welcome-projects">
      {recent.map((project) => (
        <button
          type="button"
          className={WELCOME_ROW}
          key={project.id}
          data-testid={`sessions-welcome-project-${project.id}`}
          onClick={() => void select(project.id)}
        >
          <WelcomeMark>
            <ProjectAvatar name={project.name} color={colorOf(project.id)} />
          </WelcomeMark>
          <FadeLabel className="flex-1">{project.name}</FadeLabel>
          {usedAt(project.id) > 0 && (
            <FadeLabel className={WELCOME_NOTE}>{formatCompactTime(usedAt(project.id), now)}</FadeLabel>
          )}
        </button>
      ))}
      <button
        type="button"
        className={WELCOME_ROW}
        data-testid="sessions-welcome-no-project"
        onClick={() => void select(null)}
      >
        <WelcomeMark />
        No project
      </button>
    </WelcomeGroup>
  );
}

function NoProjectState({ draft }: { draft: DraftCfg | undefined }) {
  return (
    <>
      <WelcomeHead>
        {draft == null
          ? 'Choose a project. You can write first.'
          : draft.temporary
            ? 'No project: a temporary session without a repository, deleted when closed'
            : 'No project: the agent works without a repository'}
      </WelcomeHead>
      {!draft ? (
        <RecentProjects />
      ) : (
        <p className={cn('text-body/[22px] text-muted-foreground', WELCOME_TEXT)}>
          Pick a project below to see its open tasks.
        </p>
      )}
    </>
  );
}

export function NewSessionState() {
  const threadId = useSideAwareThreadId();
  const draft = useDraftConfig(threadId);
  // The Run on card asks for the project itself.
  const asked = useRunOnHandoff(threadId)?.origin.project != null;
  return (
    <div data-testid="sessions-welcome" className="flex min-h-full flex-col justify-end">
      <div className="flex flex-col gap-[22px] -mx-4 pb-2">
        <RunOnPanel threadId={threadId} />
        {draft?.projectId != null ? (
          <ProjectState projectId={draft.projectId} draft={draft} />
        ) : (
          !asked && <NoProjectState draft={draft} />
        )}
      </div>
    </div>
  );
}
