import { useMemo } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import { useMergedProjects } from './use-merged-projects';

/** The active worker's projects under the names the sidebar shows, which stay the same on every worker. */
export function useShownProjects(projects: Project[]): Project[] {
  const merged = useMergedProjects(projects);
  return useMemo(() => {
    const names = new Map(merged.map(({ id, name }) => [id, name]));
    return projects.map((project) => {
      const name = names.get(project.id) ?? project.name;
      return name === project.name ? project : { ...project, name };
    });
  }, [projects, merged]);
}
