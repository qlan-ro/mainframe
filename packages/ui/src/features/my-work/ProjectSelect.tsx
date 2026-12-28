import type { Project } from '@qlan-ro/mainframe-types';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';

interface Props {
  projects: Project[];
  projectId: string | null;
  changeProject: (id: string | null) => void;
  testId: string;
  /** Without a frame of its own, for a row that already has one. */
  bare?: boolean;
}

export function ProjectSelect({ projects, projectId, changeProject, testId, bare = false }: Props) {
  const unavailable = projectId !== null && !projects.some((project) => project.id === projectId);
  return (
    <Select
      value={JSON.stringify(projectId)}
      onValueChange={(value) => changeProject(JSON.parse(value) as string | null)}
    >
      <SelectTrigger
        size="sm"
        className={cn(
          'max-w-40',
          bare && '-mr-1 border-transparent pr-1 shadow-none data-[size=sm]:h-6 dark:bg-transparent',
        )}
        aria-label="Project"
        data-testid={`${testId}-project`}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent className={bare ? 'w-max min-w-(--radix-select-trigger-width) max-w-72' : undefined}>
        <SelectItem value="null">No project</SelectItem>
        {unavailable && <SelectItem value={JSON.stringify(projectId)}>Unavailable project</SelectItem>}
        {projects.map((project) => (
          <SelectItem key={project.id} value={JSON.stringify(project.id)}>
            {project.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
