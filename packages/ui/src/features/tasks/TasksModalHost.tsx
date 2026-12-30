/**
 * TasksModalHost — single app-root host for the ONE task edit modal and the
 * QuickTaskDialog. The Kanban/List board moved to the body (`TasksSurface`,
 * D1/D7) — it is no longer a dialog this host owns.
 *
 * `TaskEditHost` resolves the shared edit modal (behind the store's `edit`
 * target) that the board, the panel card and the sidebar list all open.
 * `QuickTaskDialog` keeps its own per-open scope (`useModalProjectScope`),
 * seeded from the Tasks page's project filter while that page shows.
 *
 * Registers ⌘⇧T → openQuick(). Mounted once in AppShell's outlet block — so
 * unlike `useModalProjectScope`'s own internal instance (reloaded per hook,
 * per open), this component's top-level `useProjects()` never remounts and
 * never refetches on its own. Without an explicit reload here, a project
 * added after boot stays permanently absent from `projects` below: `known()`
 * keeps rejecting it and the quick-add pick list never lists it, however
 * many times it reopens. Reloading on the rising edge of its open keeps it
 * current.
 */
import React, { useEffect } from 'react';
import { loadOnOpen, usePreload } from '@/lib/load-on-open';
import { useUiPrefs } from '@/store/ui-prefs';
import { useShortcutAction } from '@/features/shortcuts/action-store';
import { useProjects } from '@/features/sessions/use-projects';
import { useModalProjectScope } from '@/features/project-scope/use-modal-project-scope';
import { useTasksModal } from './use-tasks-modal';
import { useTodosStore } from './use-todos-store';
import { useQuickDraft } from './quick-draft';
import { KeptForm } from '../shared/KeptForm';
import { IssueCreateDialog, IssueDetailDialog } from '../cloud-team/issue-dialogs';

const TaskEditHost = loadOnOpen(
  () => import('./TaskEditHost').then((m) => m.TaskEditHost),
  ({ onClose }) => onClose(),
);
const SharedTaskDialog = loadOnOpen(
  () => import('./shared/SharedTaskDialog').then((m) => m.SharedTaskDialog),
  () => useTasksModal.getState().closeShared(),
);
const QuickTaskDialog = loadOnOpen(
  () => import('./QuickTaskDialog').then((m) => m.QuickTaskDialog),
  ({ onClose }) => onClose(),
);

function usePreloadTaskDialogs() {
  usePreload(TaskEditHost);
  usePreload(SharedTaskDialog);
  usePreload(IssueCreateDialog);
  usePreload(IssueDetailDialog);
  usePreload(QuickTaskDialog);
}

interface Props {
  port: number;
}

export function TasksModalHost({ port }: Props): React.ReactElement {
  const { quickOpen, openQuick, closeQuick, edit, openEdit, closeEdit, shared } = useTasksModal();
  const { projects, reloadProjects } = useProjects();
  const onTasks = useUiPrefs((s) => s.sidebarView === 'tasks');
  const shown = useTodosStore((s) => s.filters.projects);
  const pageProjectId = onTasks && shown.length === 1 ? (shown[0] ?? null) : null;
  const quick = useModalProjectScope(quickOpen, pageProjectId);

  // Rising edge of the quick dialog — this instance's own list, not the scope
  // hook's internal one, is what `known()`/the pick list below read.
  const reloadProjectsRef = React.useRef(reloadProjects);
  reloadProjectsRef.current = reloadProjects;
  const wasOpenRef = React.useRef(false);
  useEffect(() => {
    if (quickOpen && !wasOpenRef.current) void reloadProjectsRef.current();
    wasOpenRef.current = quickOpen;
  }, [quickOpen]);

  // A project deleted while the dialog is open leaves its scope pointing at
  // nothing; falling back to the pick list keeps the surface honest without an
  // effect racing the render.
  const quickProjectId =
    quick.projectId !== null && projects.some((project) => project.id === quick.projectId) ? quick.projectId : null;

  useShortcutAction('app.quick-task', openQuick);
  usePreloadTaskDialogs();
  // Reads the saved draft now, so the first open doesn't wait for it.
  useQuickDraft();
  const quickReady = QuickTaskDialog.useReady(quickOpen, closeQuick);

  return (
    <>
      <KeptForm
        id={`task:${edit?.todoId ?? 'new'}`}
        open={edit != null}
        onOpen={() => edit && openEdit(edit)}
        onClose={closeEdit}
      >
        {(close) => <TaskEditHost key={edit!.todoId} port={port} edit={edit!} onClose={close} />}
      </KeptForm>
      {shared && <SharedTaskDialog />}

      {/* Quick-add dialog */}
      {quickReady && (
        <QuickTaskDialog
          port={port}
          projectId={quickProjectId}
          projects={projects}
          onSelectProject={quick.setProjectId}
          open={quickOpen}
          onClose={closeQuick}
        />
      )}
    </>
  );
}
