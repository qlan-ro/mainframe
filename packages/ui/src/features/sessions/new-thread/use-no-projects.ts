import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { elsewhere, useWorkerSessions } from '../runtime/worker-sessions';
import { useProjects } from '../use-projects';

export function useNoProjects() {
  const { projects, listed } = useProjects();
  const projectsElsewhere = useWorkerSessions((s) => elsewhere(s, getActiveDaemon().id, 'projects'));
  return listed && projects.length === 0 && !projectsElsewhere;
}
