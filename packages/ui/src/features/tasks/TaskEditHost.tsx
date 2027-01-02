import type { Todo } from '@/lib/api/todos';
import { useState } from 'react';
import { useProjects } from '@/features/sessions/use-projects';
import { TaskEditModal } from './sidebar/TaskEditModal';
import { TaskPage } from './TaskPage';
import { extractAllLabels } from './todos-filters';
import { useStartTodoSession } from './use-start-todo-session';
import type { TaskEditTarget } from './use-tasks-modal';
import { useTasksProjects } from './use-tasks-projects';
import { selectProjectTodos, useTodosStore } from './use-todos-store';

/**
 * The shared edit/create modal, resolved against its project's todos bucket.
 * `projects` is the scope's full candidate list — only used (and only
 * rendered) when CREATING with more than one project in scope, for the
 * create form's project select.
 */
export function TaskEditHost({ port, edit, onClose }: { port: number; edit: TaskEditTarget; onClose: () => void }) {
  const { todos } = useTodosStore(selectProjectTodos(edit.projectId));
  const { projects: allProjects } = useProjects();
  const scopeProjectIds = useTasksProjects();
  const startSession = useStartTodoSession(port);
  const [editing, setEditing] = useState<Todo | null>(null);
  const todo = edit.todoId == null ? null : (todos.find((t) => t.id === edit.todoId) ?? null);
  if (edit.todoId != null && !todo && !editing) return null;
  if (todo && !editing)
    return (
      <TaskPage
        port={port}
        todo={todo}
        close={onClose}
        edit={() => setEditing(todo)}
        start={() => {
          onClose();
          void startSession(todo.id, todo.project_id);
        }}
      />
    );
  const scopedProjects = allProjects.filter((p) => scopeProjectIds.includes(p.id));
  return (
    <TaskEditModal
      port={port}
      projectId={edit.projectId}
      todo={todo ?? editing}
      deleted={!!editing && !todo}
      allTodos={todos}
      allLabels={extractAllLabels(todos)}
      projects={scopedProjects}
      onClose={onClose}
      onStartSession={(id) => {
        const target = todos.find((t) => t.id === id);
        if (target) void startSession(target.id, target.project_id);
      }}
    />
  );
}
