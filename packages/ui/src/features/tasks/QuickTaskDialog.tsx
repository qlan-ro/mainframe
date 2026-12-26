import type { Project } from '@qlan-ro/mainframe-types';
import { Zap } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ProjectChip } from '@/components/ui/project-chip';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger } from '@/components/ui/select';
import { FadeLabel } from '@/components/ui/fade-label';
import { ProjectAvatar } from '@/features/sessions/ProjectAvatar';
import { useProjectColors } from '@/features/sessions/sidebar/project-color';
import { ProjectPickList } from '@/features/project-scope/ProjectPickList';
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

interface ProjectMenuProps {
  projects: Project[];
  projectId: string;
  disabled: boolean;
  choose: (id: string) => void;
}

function ProjectMenu({ projects, projectId, disabled, choose }: ProjectMenuProps) {
  const colorOf = useProjectColors();
  const name = projects.find((p) => p.id === projectId)?.name ?? '';
  return (
    <Select value={projectId} disabled={disabled} onValueChange={choose}>
      <SelectTrigger
        aria-label={'Project: ' + name}
        data-testid="tasks-quick-change-project"
        className="h-6! min-w-0 gap-1 border-transparent px-1 shadow-none hover:bg-sidebar-accent data-[state=open]:bg-sidebar-accent"
      >
        <ProjectChip data-testid="tasks-quick-project" projectId={projectId} name={name} size={18} />
      </SelectTrigger>
      <SelectContent className="w-56">
        <SelectGroup>
          <SelectLabel>Project</SelectLabel>
          {[...projects]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((project) => (
              <SelectItem key={project.id} value={project.id} data-testid={'tasks-quick-project-' + project.id}>
                <span className="flex min-w-0 items-center gap-2">
                  <ProjectAvatar name={project.name} color={colorOf(project.id)} />
                  <FadeLabel>{project.name}</FadeLabel>
                </span>
              </SelectItem>
            ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

export function QuickTaskDialog({ port, projectId: suggested, projects, onSelectProject, open, onClose }: Props) {
  const storage = useQuickDraft();
  const saved = storage.draft.project;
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
    onClose();
  }
  function choose(id: string) {
    void storage.change({ project: id });
    onSelectProject(id);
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
              <ProjectMenu
                projects={projects}
                projectId={projectId}
                disabled={draft.saving || !!draft.created}
                choose={choose}
              />
            )}
          </div>
          {projectId === null && <DialogDescription>Pick the project to add this task to.</DialogDescription>}
        </DialogHeader>

        {projectId === null ? (
          <ProjectPickList surface="tasks-quick" projects={projects} onSelect={choose} />
        ) : (
          <QuickTaskForm draft={draft} />
        )}
      </DialogContent>
    </Dialog>
  );
}
