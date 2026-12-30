import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { sessionLink, splitSessionSource } from '@qlan-ro/mainframe-client-core/api/session-link';
import { openSessionPlace } from '@/features/sessions/open-session-place';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { mfToast } from '@/lib/toast';
import type { Todo, UpdateTodoInput } from '@/lib/api/todos';
import { TaskMenus } from './TaskMenus';
import { TaskStatusIcon } from '../projects/page/TaskStatusIcon';
import { ChevronRight, Pencil, Play, Trash2 } from 'lucide-react';
import { useProjectsStore } from '@/store/projects';
import { FadeLabel } from '@/components/ui/fade-label';
import { STATE_NAMES } from './task-names';
import { relativeTime } from './relative-time';
import { useTasksModal } from './use-tasks-modal';
import { confirmDeleteTask } from './confirm-delete-task';
import { SavedAttachments } from './sidebar/TaskAttachments';
import { selectProjectTodos, useTodosStore } from './use-todos-store';
import { useTaskSessions } from './task-sessions';
import { TaskSessionList } from './SessionLink';

interface Props {
  port: number;
  todo: Todo;
  edit: () => void;
  close: () => void;
  start: () => void;
}

export function TaskPage({ port, todo, edit, close, start }: Props) {
  const sessions = useTaskSessions(todo.id);
  const { text, source } = splitSessionSource(todo.body);
  const project = useProjectsStore((s) => s.projects.find((p) => p.id === todo.project_id)?.name);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent data-testid="tasks-read" className="flex max-h-[85vh] flex-col sm:max-w-lg">
        <div className="pr-6 min-w-0">
          <DialogTitle fade>{todo.title}</DialogTitle>
          <DialogDescription className="wrap-anywhere max-h-14 overflow-auto">
            #{todo.number}
            {project && ' in ' + project}
            {source ? (
              <>
                , added {relativeTime(todo.created_at)} from{' '}
                <a
                  href={sessionLink(source)}
                  className="mf-link"
                  data-testid="tasks-read-source"
                  onClick={(event) => {
                    event.preventDefault();
                    close();
                    // A short selection is the title alone.
                    void openSessionPlace({ ...source, words: text.trim() || todo.title });
                  }}
                >
                  {source.title}
                </a>
              </>
            ) : (
              <>, changed {relativeTime(todo.updated_at)}</>
            )}
          </DialogDescription>
        </div>
        <div className="flex flex-col gap-4 min-h-0 overflow-auto">
          <QuickFields port={port} todo={todo} busy={busy} setBusy={setBusy} />
          <div className="text-body space-y-2 wrap-anywhere [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-5 [&_ol]:pl-5 [&_pre]:overflow-auto [&_code]:bg-muted [&_:is(h1,h2,h3,h4,h5,h6)]:font-semibold">
            <ReactMarkdown skipHtml components={{ img: ({ alt }) => <span>{alt}</span> }}>
              {text}
            </ReactMarkdown>
          </div>
          <Dependencies todo={todo} />
          <SavedAttachments port={port} todoId={todo.id} />
          <TaskSessionList ids={sessions} close={close} />
        </div>
        <TaskFooter port={port} todo={todo} busy={busy} start={start} edit={edit} close={close} />
      </DialogContent>
    </Dialog>
  );
}

function QuickFields({
  port,
  todo,
  busy,
  setBusy,
}: Pick<Props, 'port' | 'todo'> & { busy: boolean; setBusy: (busy: boolean) => void }) {
  async function save(change: UpdateTodoInput) {
    setBusy(true);
    try {
      await useTodosStore.getState().update(port, todo.id, change, todo.project_id);
    } catch {
      mfToast.error('Couldn’t update the task. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={busy ? 'pointer-events-none opacity-60' : ''} inert={busy}>
      <TaskMenus todo={todo} save={(change) => void save(change)} />
    </div>
  );
}

function Dependencies({ todo }: { todo: Todo }) {
  const { todos } = useTodosStore(selectProjectTodos(todo.project_id));
  if (!todo.dependencies.length) return null;
  return (
    <section className="space-y-1">
      <h3 className="text-label font-medium text-muted-foreground">Depends on</h3>
      {todo.dependencies.map((number) => {
        const task = todos.find((t) => t.number === number);
        if (!task)
          return (
            <div key={number} className="text-muted-foreground">
              #{number} unavailable
            </div>
          );
        return (
          <Button
            key={number}
            variant="outline"
            className="w-full"
            data-testid={'tasks-read-dependency-' + number}
            onClick={() => useTasksModal.getState().openEdit({ projectId: todo.project_id, todoId: task.id })}
          >
            <span aria-hidden>
              <TaskStatusIcon status={task.status} />
            </span>
            <span className="text-accent-ink tabular-nums">#{number}</span>
            <FadeLabel className="flex-1 text-left">{task.title}</FadeLabel>
            <span className="text-xs text-muted-foreground">{STATE_NAMES[task.resolution ?? task.status]}</span>
            <ChevronRight />
          </Button>
        );
      })}
    </section>
  );
}

function TaskFooter({ port, todo, busy, start, edit, close }: Props & { busy: boolean }) {
  async function destroy(anchor: HTMLElement) {
    const remove = () => useTodosStore.getState().remove(port, todo.id, todo.project_id);
    const removed = await confirmDeleteTask(todo, remove, anchor);
    if (removed) close();
  }
  return (
    <DialogFooter className="flex-row flex-wrap items-center">
      <Button
        variant="ghost"
        size="icon"
        className="mr-auto text-destructive"
        aria-label="Delete task"
        data-testid="tasks-read-delete"
        disabled={busy}
        onClick={(event) => void destroy(event.currentTarget)}
      >
        <Trash2 />
      </Button>
      <Button variant="outline" disabled={busy} data-testid="tasks-read-edit" onClick={edit}>
        <Pencil />
        Edit
      </Button>
      <Button disabled={busy} data-testid="tasks-read-start" onClick={start}>
        <Play />
        Start session
      </Button>
    </DialogFooter>
  );
}
