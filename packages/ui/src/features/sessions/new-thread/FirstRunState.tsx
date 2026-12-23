import { useState } from 'react';
import { CreateProjectDialog } from '@/features/projects/CreateProjectDialog';
import { Button } from '@/components/ui/button';
import { FolderGit2, FolderPlus, SquareDashedBottom } from 'lucide-react';
import { useProjects } from '../use-projects';
import { useAddProject } from '../use-add-project';
import { useSelectDraftProject } from './use-select-draft-project';

export function FirstRunState() {
  const [creating, setCreating] = useState(false);
  const { reloadProjects } = useProjects();
  const addProject = useAddProject(reloadProjects);
  const selectProject = useSelectDraftProject();
  async function openFolder() {
    const projectId = await addProject();
    if (projectId) await selectProject(projectId);
  }

  return (
    <div
      data-testid="sessions-firstrun"
      className="mx-auto flex w-full max-w-[440px] flex-col items-center gap-4 py-12 text-center"
    >
      <span
        aria-hidden
        className="flex size-[44px] items-center justify-center rounded-[12px]"
        style={{ color: 'var(--primary)', background: 'color-mix(in srgb, var(--primary) 7%, transparent)' }}
      >
        <FolderGit2 size={22} />
      </span>
      <div className="flex flex-col gap-1.5">
        <h1 className="text-lg font-semibold text-foreground">Welcome to Mainframe</h1>
        <p className="text-sm text-muted-foreground">
          Create a project for your sessions and bots, or start a conversation without one.
        </p>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          data-testid="sessions-firstrun-add-project"
          onClick={() => setCreating(true)}
          className="inline-flex h-[30px] items-center gap-1.5 rounded-[8px] bg-accent-fill px-3.5 text-xs font-semibold text-primary-foreground transition-opacity hover:brightness-95"
        >
          <FolderPlus size={14} />
          Add project…
        </button>
        <button
          type="button"
          data-testid="sessions-firstrun-no-project"
          onClick={() => void selectProject(null)}
          className="inline-flex h-[30px] items-center gap-1.5 rounded-[8px] border border-border px-3.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
        >
          <SquareDashedBottom size={14} />
          Start with no project
        </button>
      </div>
      <Button
        variant="link"
        size="sm"
        data-testid="sessions-firstrun-register-folder"
        onClick={() => void openFolder()}
      >
        Open an existing folder
      </Button>
      {creating && <CreateProjectDialog close={() => setCreating(false)} />}
    </div>
  );
}
