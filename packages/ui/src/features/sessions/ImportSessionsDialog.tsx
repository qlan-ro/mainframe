/**
 * Import external sessions — CLI transcripts that exist on disk but have never
 * been adopted as Mainframe chats.
 *
 * Two steps, because discovery is per project: pick the project, then the
 * transcript.
 */
import { FadeLabel } from '@/components/ui/fade-label';
import { useEffect, useMemo, useState } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { useProjectColors } from '@/features/sessions/sidebar/project-color';
import { ProjectAvatar } from './ProjectAvatar';
import { ImportSessionList } from './ImportSessionList';

interface ProjectPickerProps {
  projects: readonly Project[];
  onSelect: (projectId: string) => void;
}

function ProjectPicker({ projects, onSelect }: ProjectPickerProps) {
  const projectColor = useProjectColors();
  const sorted = useMemo(() => [...projects].sort((a, b) => a.name.localeCompare(b.name)), [projects]);

  return (
    <div className="flex flex-col gap-0.5">
      {sorted.map((project) => (
        <Hint key={project.id} label={project.path} side="right">
          <Button
            data-testid={`sessions-import-project-${project.id}`}
            variant="ghost"
            className="w-full justify-start font-normal"
            onClick={() => onSelect(project.id)}
          >
            <ProjectAvatar name={project.name} color={projectColor(project.id)} />
            <FadeLabel>{project.name}</FadeLabel>
          </Button>
        </Hint>
      ))}
    </div>
  );
}

interface ImportSessionsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  port: number;
  projects: readonly Project[];
}

export function ImportSessionsDialog({ open, onOpenChange, port, projects }: ImportSessionsDialogProps) {
  const [projectId, setProjectId] = useState<string | null>(null);

  // Reopening restarts the flow.
  useEffect(() => {
    if (open) setProjectId(null);
  }, [open]);

  const project = projects.find((p) => p.id === projectId) ?? null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="sessions-import-dialog" className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Import external sessions</DialogTitle>
          <DialogDescription>
            {projectId === null ? 'Pick the project to import into.' : 'Sessions run outside Mainframe.'}
          </DialogDescription>
        </DialogHeader>

        {projectId === null ? (
          <ProjectPicker projects={projects} onSelect={setProjectId} />
        ) : (
          <ImportSessionList
            port={port}
            projectId={projectId}
            projectPath={project?.path}
            onDone={() => onOpenChange(false)}
            onBack={() => setProjectId(null)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
