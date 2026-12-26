import { inProjectWorkspace } from '@/lib/daemon/workspace';
import type { ReactNode } from 'react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { CornerDownLeft, Loader2 } from 'lucide-react';
import { ChecklistIcon } from '@/components/ui/glyphs';
import { Check } from 'lucide-react';
import { moveTodo, type Todo } from '@/lib/api/todos';
import { focusVisibleComposer } from '@/features/chat/composer/focus-composer';
import { useTodosStore } from '@/features/tasks/use-todos-store';
import { draftEnvironment } from '@/features/chat/composer/strips/draft-environment';
import { useFolderSessions } from '@/features/chat/composer/strips/use-folder-sessions';
import { useProjectBranch } from '@/features/chat/composer/strips/project-branches';
import { useSideAwareThreadId } from '@/features/side-chat/side-chat-scope';
import { useDaemonPort } from '../runtime/daemon-port-context';
import { patchDraftConfig, useDraftConfig, type DraftCfg } from '../runtime/draft-config';
import { useShownProjects } from '../sidebar/use-shown-projects';
import { useProjects } from '../use-projects';
import { RunOnPanel } from '../run-on/RunOnPanel';
import { useRunOnHandoff } from '../run-on/run-on-handoff';
import { useSelectDraftProject } from './use-select-draft-project';
import { useThreadItems } from '../runtime/use-thread-items';
import { listedThreadItemsToSessionItems } from '../view-model/task-chats';
import { sortProjectsByRecentActivity } from '../view-model/project-activity';
import { useProjectTasks } from './use-project-tasks';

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

function Head({ project, children }: { project?: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span
        aria-hidden
        data-testid="sessions-welcome-tile"
        className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-[color-mix(in_srgb,var(--foreground)_7%,transparent)] text-headline/[22px] font-semibold text-ink-secondary ring-1 ring-border ring-inset"
      >
        {project?.trim().charAt(0).toUpperCase() || '–'}
      </span>
      <div className="min-w-0">
        <h1 className="text-[19px]/6.5 font-semibold tracking-[-0.01em] wrap-anywhere text-foreground">
          {project ? `What’s next for ${project}?` : 'What’s next?'}
        </h1>
        <p data-testid="sessions-welcome-where" className="text-body/4.5 text-muted-foreground">
          {children}
        </p>
      </div>
    </div>
  );
}

function Group({ label, testId, children }: { label: string; testId: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} data-testid={testId} className="flex flex-col">
      <div aria-hidden className="px-2 pb-1.5 text-label font-medium text-muted-foreground">
        {label}
      </div>
      {children}
    </div>
  );
}

const ROW =
  'group/row flex h-8 min-w-0 items-center gap-2.5 rounded-md px-2 text-left text-row/[22px] text-ink-secondary hover:bg-sidebar-accent hover:text-foreground focus-visible:focus-line-inset';
const ROW_ICON = 'size-4 shrink-0 text-muted-foreground';

/** A list that has nothing to show yet, or could not be read. Empty, it isn't there at all. */
function ListNote({
  state,
  what,
  testId,
  retry,
}: {
  state: 'loading' | 'failed';
  what: string;
  testId: string;
  retry: () => void;
}) {
  return (
    <div role="status" className="flex h-8 items-center gap-2 px-2 text-body text-muted-foreground">
      {state === 'loading' ? (
        <>
          <Loader2 aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />
          Loading {what}…
        </>
      ) : (
        <>
          Couldn’t load {what}.
          <button
            type="button"
            data-testid={testId}
            onClick={retry}
            className="h-6 rounded-sm px-1.5 font-medium text-accent-ink hover:bg-sidebar-accent focus-visible:focus-line"
          >
            Try again
          </button>
        </>
      )}
    </div>
  );
}

function StartFromTask({ projectId }: { projectId: string }) {
  const threadId = useSideAwareThreadId();
  const selected = useDraftConfig(threadId)?.taskKey;
  const { tasks, state, reload } = useProjectTasks(useDaemonPort(), projectId);
  if (tasks.length === 0 && state === 'ready') return null;
  const daemonId = getActiveDaemon().id;
  const start = (todo: Todo) => {
    if (!threadId || getActiveDaemon().id !== daemonId) return;
    const taskKey = `todo:${todo.id}` as const;
    const task = {
      title: todo.title,
      prompt: [`Work on task #${todo.number}: ${todo.title}`, todo.body?.trim()].filter(Boolean).join('\n'),
      async accepted(port: number) {
        await moveTodo(port, todo.id, 'in_progress');
        if (getActiveDaemon().id === daemonId) await useTodosStore.getState().load(port, projectId);
      },
    };
    patchDraftConfig(threadId, selected === taskKey ? { task: undefined, taskKey: undefined } : { taskKey, task });
    focusVisibleComposer();
  };
  return (
    <Group label="Start from a project task" testId="sessions-welcome-tasks">
      {state !== 'ready' && (
        <ListNote state={state} what="project tasks" testId="sessions-welcome-tasks-retry" retry={reload} />
      )}
      {tasks.map((todo) => (
        <button
          key={todo.id}
          type="button"
          data-testid={`sessions-welcome-task-${todo.number}`}
          className={ROW}
          aria-pressed={selected === `todo:${todo.id}`}
          onClick={() => start(todo)}
        >
          {selected === `todo:${todo.id}` ? (
            <Check aria-hidden className={ROW_ICON} />
          ) : (
            <ChecklistIcon aria-hidden className={ROW_ICON} />
          )}
          <span className="min-w-0 flex-1 truncate">{todo.title}</span>
          <span className="shrink-0 text-meta/[1.45] text-muted-foreground tabular-nums">#{todo.number}</span>
          <CornerDownLeft
            aria-hidden
            className="size-3 shrink-0 text-muted-foreground opacity-0 group-hover/row:opacity-100 group-focus-visible/row:opacity-100"
          />
        </button>
      ))}
    </Group>
  );
}

function ProjectState({ projectId, draft }: { projectId: string; draft: DraftCfg }) {
  const projects = useShownProjects(useProjects().projects);
  const project = projects.find((p) => p.id === projectId);
  const selectedFolder = draft.boundProjectPath;
  const actualFolder = selectedFolder ?? project?.path;
  const { active: inFolder } = useFolderSessions(projectId, project?.path);
  const busy = draft.pendingWorktree ? [] : inFolder(draft.worktreePath ?? actualFolder);
  const { branch } = useProjectBranch(useDaemonPort(), projectId, actualFolder, selectedFolder);
  return (
    <>
      <Head project={project?.name}>
        <Where draft={draft} branch={branch} />
      </Head>
      {busy.length > 0 && (
        <p role="status" className="text-sm text-muted-foreground wrap-anywhere">
          Also working in this folder — {busy.map((item) => item.title || 'Untitled session').join(', ')}
        </p>
      )}
      {!inProjectWorkspace() && <StartFromTask projectId={projectId} />}
    </>
  );
}

function RecentProjects() {
  const select = useSelectDraftProject();
  const projects = useShownProjects(useProjects().projects);
  const recent = sortProjectsByRecentActivity(projects, listedThreadItemsToSessionItems(useThreadItems())).slice(0, 5);
  return (
    <Group label="Recent projects" testId="sessions-welcome-projects">
      {recent.map((project) => (
        <button
          type="button"
          className={ROW}
          key={project.id}
          data-testid={`sessions-welcome-project-${project.id}`}
          onClick={() => void select(project.id)}
        >
          <span className="truncate">{project.name}</span>
        </button>
      ))}
      <button type="button" className={ROW} data-testid="sessions-welcome-no-project" onClick={() => void select(null)}>
        No project
      </button>
    </Group>
  );
}

function NoProjectState({ draft }: { draft: DraftCfg | undefined }) {
  return (
    <>
      <Head>
        {draft == null
          ? 'Choose a project to get started.'
          : draft.temporary
            ? 'No project: a temporary session without a repository, deleted when closed'
            : 'No project: the agent works without a repository'}
      </Head>
      {!draft ? (
        <RecentProjects />
      ) : (
        <p className="px-2 text-body/[22px] text-muted-foreground">Pick a project below to see its open tasks.</p>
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
      <div className="flex flex-col gap-[22px] px-1 pb-3">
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
