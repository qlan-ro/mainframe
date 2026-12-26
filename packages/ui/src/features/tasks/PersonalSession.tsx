import { Button } from '@/components/ui/button';
import { useKnownDaemonPort } from '../sessions/runtime/daemon-port-context';
import { SessionLink } from './TaskSession';
import { useTaskSessions } from './task-sessions';
import { useStartTodoSession } from './use-start-todo-session';
import type { Todo } from '@/lib/api/todos';
import { mfToast } from '@/lib/toast';

export function PersonalSession({ todo }: { todo: Todo }) {
  const id = useTaskSessions(todo.id)?.[0];
  const port = useKnownDaemonPort();
  if (port === null) return null;
  return id ? <SessionLink id={id} /> : <Start port={port} todo={todo} />;
}

function Start({ todo, port }: { todo: Todo; port: number }) {
  const start = useStartTodoSession(port);
  return (
    <Button
      data-testid={'task-start-' + todo.id}
      size="xs"
      variant="ghost"
      onClick={() =>
        void start(todo.id, todo.project_id, todo.status).catch(() => mfToast.error('Couldn’t start a session'))
      }
    >
      Start
    </Button>
  );
}
