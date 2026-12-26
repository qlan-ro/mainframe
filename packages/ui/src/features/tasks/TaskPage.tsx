import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { mfToast } from '@/lib/toast';
import type { Todo, UpdateTodoInput } from '@/lib/api/todos';
import { TaskSelectFields } from './sidebar/TaskSelectFields';
import { useTodosStore } from './use-todos-store';
import { useTaskSessions } from './task-sessions';
import { SessionLink } from './TaskSession';

interface Props {
  port: number;
  todo: Todo;
  edit: () => void;
  close: () => void;
  start: () => void;
}

export function TaskPage({ port, todo, edit, close, start }: Props) {
  const sessions = useTaskSessions(todo.id);
  const [busy, setBusy] = useState(false);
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
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent data-testid="tasks-read" className="flex flex-col max-h-[85vh]">
        <DialogTitle className="pr-6 wrap-anywhere">{todo.title}</DialogTitle>
        <div className={busy ? 'pointer-events-none opacity-60' : ''} inert={busy}>
          <TaskSelectFields
            type={todo.type}
            priority={todo.priority}
            status={todo.status}
            onTypeChange={(type) => void save({ type })}
            onPriorityChange={(priority) => void save({ priority })}
            onStatusChange={(status) => void save({ status })}
          />
        </div>
        <div className="min-h-0 overflow-auto mf-prose wrap-anywhere">
          <ReactMarkdown skipHtml components={{ img: ({ alt }) => <span>{alt}</span> }}>
            {todo.body}
          </ReactMarkdown>
          {sessions?.map((id) => (
            <SessionLink key={id} id={id} close={close} />
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={busy} data-testid="tasks-read-edit" onClick={edit}>
            Edit
          </Button>
          <Button disabled={busy} data-testid="tasks-read-start" onClick={start}>
            Start session
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
