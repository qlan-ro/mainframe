/**
 * Create or edit a task. All state and both write paths live in `use-task-form`;
 * this file is the dialog's shape.
 *
 * Project chips: when CREATING with more than one project in scope, a
 * "Project" field (avatar chips, `TaskProjectChips`) lets the user retarget
 * away from the default the caller seeded (`resolveDefaultTaskProject`).
 * Editing an existing todo never shows it — its project is fixed.
 */
import { useState } from 'react';
import { PlayIcon, Trash2Icon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { DialogScroll } from '@/components/ui/dialog-scroll';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { Project } from '@qlan-ro/mainframe-types';
import type { Todo } from '@/lib/api/todos';
import { TaskProjectChips } from './TaskProjectChips';
import { TaskAttachments } from './TaskAttachments';
import { TaskMetaFields } from './TaskMetaFields';
import { TaskSelectFields } from './TaskSelectFields';
import { useUnsavedForm } from '@/features/shared/use-unsaved-form';
import { extractAllLabels } from '../todos-filters';
import { selectProjectTodos, useTodosStore } from '../use-todos-store';
import { useTaskForm } from './use-task-form';

interface ModalFooterProps {
  todo?: Todo | null;
  saving: boolean;
  canSave: boolean;
  retry: boolean;
  deleted?: boolean;
  uploading: boolean;
  onDelete: () => void;
  onStartSession?: (todoId: string) => void;
}

function ModalFooter({ todo, retry, deleted, uploading, saving, canSave, onDelete, onStartSession }: ModalFooterProps) {
  return (
    <DialogFooter className="items-center">
      {todo && (
        <Button
          type="button"
          data-testid="tasks-edit-delete"
          aria-label="Delete task"
          variant="ghost"
          size="icon-sm"
          disabled={saving}
          onClick={onDelete}
          className="text-destructive hover:bg-destructive/10 hover:text-destructive sm:mr-auto"
        >
          <Trash2Icon />
        </Button>
      )}
      {todo && todo.status !== 'done' && onStartSession && (
        <Button
          type="button"
          data-testid="tasks-edit-start"
          variant="secondary"
          disabled={saving}
          onClick={() => onStartSession(todo.id)}
        >
          <PlayIcon />
          Start session
        </Button>
      )}
      <DialogClose asChild>
        <Button type="button" data-testid="tasks-edit-cancel" variant="outline" disabled={saving}>
          Cancel
        </Button>
      </DialogClose>
      <Button
        type="submit"
        data-testid="tasks-edit-save"
        busy={saving}
        disabled={uploading}
        disabledReason={canSave ? undefined : 'Give the task a title first'}
      >
        {retry ? 'Retry' : deleted ? 'Save as new task' : todo ? 'Save changes' : 'Create task'}
      </Button>
    </DialogFooter>
  );
}

interface TaskEditModalProps {
  port: number;
  /** The default target (caller-resolved — `resolveDefaultTaskProject`). */
  projectId: string;
  todo?: Todo | null;
  deleted?: boolean;
  allTodos: Todo[];
  allLabels: string[];
  /** The scope's candidate projects — a select renders only when creating
   *  (`todo == null`) AND there is more than one. Defaults to none. */
  projects?: Project[];
  onClose: () => void;
  onStartSession?: (todoId: string) => void;
}

export function TaskEditModal({
  port,
  projectId: initialProjectId,
  todo,
  deleted,
  allTodos: initialTodos,
  allLabels: initialLabels,
  projects = [],
  onClose,
  onStartSession,
}: TaskEditModalProps) {
  const [projectId, setProjectId] = useState(initialProjectId);
  const { todos } = useTodosStore(selectProjectTodos(projectId));
  const allTodos = projectId === initialProjectId ? initialTodos : todos;
  const allLabels = projectId === initialProjectId ? initialLabels : extractAllLabels(todos);
  const form = useTaskForm({ port, projectId, todo, deleted, allLabels, onClose });
  const { fields, set } = form;
  const { leave, keepOpen, shown } = useUnsavedForm({
    changed: form.changed || projectId !== initialProjectId,
    saving: form.saving,
    notice: todo ? `“${todo.title}” wasn’t saved` : 'New task wasn’t saved',
    onClose,
  });
  const projectName = projects.find((p) => p.id === projectId)?.name ?? 'this project';
  function chooseProject(next: string) {
    if (next === projectId) return;
    set('dependencies')([]);
    setProjectId(next);
    void useTodosStore.getState().load(port, next);
  }
  const showProjectField = todo == null && projects.length > 1;

  return (
    <Dialog open={shown} onOpenChange={(next) => !next && leave()}>
      <DialogContent
        showCloseButton={false}
        resizeKey="tasks-sidebar-edit"
        className="flex max-h-[85vh] flex-col sm:max-w-lg"
        onInteractOutside={keepOpen}
        {...(todo && !form.removed && { 'aria-describedby': undefined })}
      >
        <DialogHeader>
          <DialogTitle>{todo ? `Edit task #${todo.number}` : 'New task'}</DialogTitle>
          {form.removed && (
            <DialogDescription role="alert">
              This task was deleted. You can save your changes as a new task.
            </DialogDescription>
          )}
          {!todo && <DialogDescription>{`Goes to ${projectName}. Only you see this task.`}</DialogDescription>}
        </DialogHeader>

        <form onSubmit={form.submit} className="flex min-h-0 flex-1 flex-col gap-4">
          <fieldset className="contents" disabled={form.saving} inert={form.saving}>
            <DialogScroll>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="tasks-edit-title">Title</Label>
                <Input
                  id="tasks-edit-title"
                  data-testid="tasks-edit-title"
                  value={fields.title}
                  onChange={(e) => set('title')(e.target.value)}
                  autoFocus
                  required
                  lead
                />
              </div>

              <div className="flex flex-col gap-3">
                {showProjectField && !form.created && !form.saving && (
                  <div className="flex flex-col gap-1.5">
                    <Label>Project</Label>
                    <TaskProjectChips projects={projects} value={projectId} onChange={chooseProject} />
                  </div>
                )}

                <TaskSelectFields
                  canResolve={todo != null}
                  type={fields.type}
                  onTypeChange={set('type')}
                  priority={fields.priority}
                  onPriorityChange={set('priority')}
                  status={fields.status}
                  onStatusChange={set('status')}
                />
              </div>

              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <Label htmlFor="tasks-edit-body">Description</Label>
                    <span className="text-xs text-muted-foreground">Markdown — paste an image to attach</span>
                  </div>
                  <Textarea
                    id="tasks-edit-body"
                    data-testid="tasks-edit-body"
                    rows={4}
                    value={fields.body}
                    onChange={(e) => set('body')(e.target.value)}
                    onPaste={form.attachments.paste}
                    className="max-h-[min(16rem,40dvh)] overflow-y-auto resize-none"
                  />
                </div>

                {form.attachments.error && <p className="text-sm text-fail">{form.attachments.error}</p>}

                <TaskAttachments {...form.attachments} />
              </div>

              <TaskMetaFields
                labelList={fields.labelList}
                onLabelChange={set('labelList')}
                labelDraft={fields.labelDraft}
                onLabelDraftChange={set('labelDraft')}
                askLabel={form.askLabel}
                labelInput={form.labelInput}
                allLabels={allLabels}
                assignees={fields.assignees}
                onAssigneesChange={set('assignees')}
                milestone={fields.milestone}
                onMilestoneChange={set('milestone')}
                dependencies={fields.dependencies}
                onDepsChange={set('dependencies')}
                currentNumber={todo?.number}
                allTodos={allTodos}
              />
            </DialogScroll>
          </fieldset>

          <ModalFooter
            todo={form.removed || form.created ? null : todo}
            deleted={form.removed}
            uploading={form.attachments.uploading || form.attachments.copying}
            retry={form.created}
            saving={form.saving}
            canSave={fields.title.trim().length > 0}
            onDelete={() => void form.destroy()}
            onStartSession={
              onStartSession &&
              ((id) =>
                leave(() => {
                  onStartSession(id);
                  onClose();
                }))
            }
          />
        </form>
      </DialogContent>
    </Dialog>
  );
}
