import { Play } from 'lucide-react';
import { useStartingTask } from './use-task-start';
import { Button } from '@/components/ui/button';
import { useKnownDaemonPort } from '../sessions/runtime/daemon-port-context';
import { SessionLink } from './SessionLink';
import { useTaskSessions } from './task-sessions';
import { useStartTodoSession } from './use-start-todo-session';
import type { Todo } from '@/lib/api/todos';

export function PersonalSession({ todo }: { todo: Todo }) {
  const id = useTaskSessions(todo.id)?.[0];
  const port = useKnownDaemonPort();
  if (port === null) return null;
  return id ? <SessionLink id={id} /> : <Start port={port} todo={todo} />;
}

function Start({ todo, port }: { todo: Todo; port: number }) {
  const start = useStartTodoSession(port);
  const busy = useStartingTask(`todo:${todo.id}`);
  return (
    <Button
      busy={busy}
      aria-label="Start session"
      data-testid={'task-start-' + todo.id}
      size="xs"
      variant="ghost"
      onClick={() => void start(todo.id, todo.project_id)}
    >
      <Play />
      Start
    </Button>
  );
}
