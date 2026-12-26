import { useState } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import { Zap } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ProjectChip } from '@/components/ui/project-chip';
import { ProjectPickList } from '@/features/project-scope/ProjectPickList';
import { Button } from '@/components/ui/button';
import { QuickTaskForm } from './QuickTaskForm';
import { useQuickDraft } from './quick-draft';
import { useQuickTask } from './use-quick-task';

interface Props {
  port: number;
  /** The host's per-open scope; null when no project resolved. */
  projectId: string | null;
  projects: Project[];
  onSelectProject: (projectId: string) => void;
  open: boolean;
  onClose: () => void;
}

export function QuickTaskDialog({ port, projectId: suggested, projects, onSelectProject, open, onClose }: Props) {
  const storage = useQuickDraft();
  const saved = storage.draft.project;
  const [picking, setPicking] = useState(false);
  const projectId = saved && projects.some((p) => p.id === saved) ? saved : saved ? null : suggested;
  const projectName = projects.find((p) => p.id === projectId)?.name ?? '';
  const draft = useQuickTask({
    storage,
    port,
    projectId,
    projectName,
    open,
    onClose,
  });
  function leave() {
    if (draft.saving) return;
    if (!draft.changed) void storage.change({ project: null });
    setPicking(false);
    onClose();
  }
  if (!storage.ready) return null;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) leave();
      }}
    >
      <DialogContent
        data-testid="tasks-quick-dialog"

        resizeKey={projectId !== null ? 'tasks-quick' : undefined}
        className={projectId === null ? 'sm:max-w-sm' : 'max-w-md w-full max-h-[90vh] flex flex-col p-0 gap-0'}
        closeButtonClassName={projectId === null ? undefined : 'top-1.5'}
      >
        {/* pr-12 clears the stock close button. */}
        <DialogHeader className={projectId === null ? undefined : 'shrink-0 border-b px-4 py-3 pr-12'}>
          <div className="flex min-w-0 items-center gap-2">
            <DialogTitle className="flex shrink-0 items-center gap-1.5">
              <Zap size={13} className="text-accent-ink shrink-0" aria-hidden />
              Quick task
            </DialogTitle>
            {projectId !== null && (
              <Button
                variant="ghost"
                size="xs"
                data-testid="tasks-quick-change-project"
                disabled={draft.saving || !!draft.created}
                onClick={() => setPicking(!picking)}
              >
                <ProjectChip data-testid="tasks-quick-project" projectId={projectId} name={projectName} size={18} />
              </Button>
            )}
          </div>
          {projectId === null && <DialogDescription>Pick the project to add this task to.</DialogDescription>}
        </DialogHeader>

        {projectId === null || picking ? (
          <ProjectPickList
            surface="tasks-quick"
            projects={projects}
            onSelect={(id) => {
              void storage.change({ project: id });
              onSelectProject(id);
              setPicking(false);
            }}
          />
        ) : (
          <QuickTaskForm draft={draft} />
        )}
      </DialogContent>
    </Dialog>
  );
}
