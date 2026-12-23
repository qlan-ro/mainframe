import type { Project } from '@qlan-ro/mainframe-types';
import { seedProjectScope } from '@/features/project-scope/seed-project-scope';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { useProjects } from '@/features/sessions/use-projects';
import { useSetupAdvisor } from './use-setup-advisor';

/** The project the advisor analyzes: the one picked here, else the open session's, else the only one. */
export function useAdvisorProject(): { projects: Project[]; projectId: string | null } {
  const { projects } = useProjects();
  const picked = useSetupAdvisor((s) => s.projectId);
  const sessionProjectId = useActiveIdentity().projectId ?? null;
  const known = projects.some((p) => p.id === picked);
  return { projects, projectId: known ? picked : seedProjectScope({ sessionProjectId, projects }) };
}
