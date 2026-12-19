import { isRunningFromState, useChatExtrasSelector } from '../chat/runtime/chat-extras';
import { inProjectWorkspace } from '@/lib/daemon/workspace';
import { BranchList } from '../branch-view/BranchList';
import { useSharedWork } from '../cloud/workspace';
import { InstructionNotice } from '../cloud/TeamInstructions';
import { useProjectKnowledge } from '../cloud/project-knowledge';
import { SharedIssues } from '../cloud/SharedWork';
import { useNow } from '@/lib/use-now';
import { ProjectArtifacts } from './ProjectArtifacts';
import { useAui } from '@assistant-ui/react';
import { CircleDashed, MessageCircle, Plus } from 'lucide-react';
import type { Project, BotDirectory } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { OverviewCard } from './OverviewCard';
import { useProjectTasks } from '../sessions/new-thread/use-project-tasks';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { useTasksModal } from '../tasks/use-tasks-modal';
import { useThreadItems } from '../sessions/runtime/use-thread-items';
import { listedThreadItemsToSessionItems } from '../sessions/view-model/task-chats';
import { sessionStatus } from '../sessions/view-model/session-status';
import type { SessionItem } from '../sessions/view-model/chat-to-thread-custom';
import { formatCompactTime } from '../sessions/compact-time';
import { ProjectSettings } from './ProjectSettings';

interface Props {
  project: Project;
  directory: BotDirectory;
}

function Tasks({ id }: { id: string }) {
  const { tasks, state, reload } = useProjectTasks(useDaemonPort(), id);
  const open = useTasksModal((s) => s.openEdit);
  const add = (
    <Button
      aria-label="New project task"
      data-testid="project-task-new"
      variant="ghost"
      size="icon-xs"
      onClick={() => open({ projectId: id, todoId: null })}
    >
      <Plus />
    </Button>
  );
  return (
    <OverviewCard title="Tasks" action={add}>
      {state === 'failed' && (
        <Button variant="link" data-testid="project-task-retry" onClick={reload}>
          Couldn’t load tasks. Retry
        </Button>
      )}
      {state === 'loading' && (
        <span role="status" className="p-1 text-sm text-muted-foreground">
          Loading tasks…
        </span>
      )}
      {state === 'ready' && !tasks.length && <p className="p-1 text-sm text-muted-foreground">No open tasks</p>}
      {tasks.map((todo) => (
        <Button
          variant="ghost"
          size="sm"
          key={todo.id}
          className="justify-start px-1 font-normal"
          data-testid={`project-task-${todo.number}`}
          onClick={() => open({ projectId: id, todoId: todo.id })}
        >
          <CircleDashed className="text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate text-left">{todo.title}</span>
          <span className="text-meta text-muted-foreground">#{todo.number}</span>
        </Button>
      ))}
    </OverviewCard>
  );
}

function Activity({ sessions }: { sessions: SessionItem[] }) {
  const aui = useAui();
  const now = useNow();
  return sessions.map((item) => (
    <Button
      key={item.id}
      variant="ghost"
      size="sm"
      className="justify-start px-1 font-normal"
      data-testid={`project-activity-${item.id}`}
      onClick={() => void aui.threads.switchToThread(item.id)}
    >
      <MessageCircle className="text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate text-left">{item.title || 'Untitled session'}</span>
      <span className="text-meta text-muted-foreground">{formatCompactTime(item.custom.updatedAt, now)}</span>
    </Button>
  ));
}

function OverviewTitle({ project, directory, access }: Props & { access: ReturnType<typeof useProjectKnowledge> }) {
  const subtitle = access
    ? 'Shared project · ' + (access.project.role === 'owner' ? 'Owner' : 'Member')
    : 'Private workspace';
  return (
    <div className="flex items-center gap-2">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border bg-muted text-sm font-medium">
        {Array.from(project.name)[0]?.toUpperCase()}
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-base font-semibold">{project.name}</h2>
        <p className="text-meta text-muted-foreground">{subtitle}</p>
      </div>
      <ProjectSettings project={project} directory={directory} access={access} />
    </div>
  );
}

export function ProjectOverview({ project, directory }: Props) {
  const access = useProjectKnowledge(useSharedWork(project.id));
  const { id: projectId } = project;
  const running = useChatExtrasSelector((extras) => !!extras && isRunningFromState(extras.state));
  const items = useThreadItems();
  const sessions = listedThreadItemsToSessionItems(items).filter(
    (item) =>
      item.custom.projectId === projectId && !directory.bots.some((bot) => bot.chatId === (item.remoteId ?? item.id)),
  );
  const waiting = sessions.filter((item) => sessionStatus(item.custom) === 'needs-you');
  const recent = sessions
    .filter((item) => sessionStatus(item.custom) !== 'needs-you')
    .sort((a, b) => b.custom.updatedAt - a.custom.updatedAt)
    .slice(0, 3);
  return (
    <section
      aria-label="Project overview"
      data-testid="project-overview"
      className="flex w-2/5 min-w-0 max-w-md shrink-0 flex-col gap-3 overflow-y-auto border-r border-border p-4"
    >
      <OverviewTitle project={project} directory={directory} access={access} />
      {access?.value && (
        <InstructionNotice key={access.project.membershipId} access={{ ...access, value: access.value }} />
      )}
      <OverviewCard title="Needs attention">
        {waiting.length ? (
          <Activity sessions={waiting} />
        ) : (
          <p className="p-1 text-sm text-muted-foreground">Nothing needs you right now.</p>
        )}
      </OverviewCard>
      <SharedIssues localId={projectId} />
      <BranchList localId={projectId} />
      {!inProjectWorkspace() && <Tasks id={projectId} />}
      <ProjectArtifacts projectId={projectId} running={running} />
      {!!recent.length && (
        <OverviewCard title="Activity">
          <Activity sessions={recent} />
        </OverviewCard>
      )}
    </section>
  );
}
