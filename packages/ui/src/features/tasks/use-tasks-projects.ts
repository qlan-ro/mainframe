import { useMemo } from 'react';
import { useProjects } from '@/features/sessions/use-projects';

/** Every project on this worker, for the Tasks page and its sidebar list. The page narrows them with its own filter. */
export function useTasksProjects(): string[] {
  const { projects } = useProjects();
  return useMemo(() => projects.map((p) => p.id), [projects]);
}
