import { useKnownCloud } from './known';
import { boundProject } from './workspace';

/** Who is in a shared project, from the last answer Cloud gave. Nothing for a private project. */
export function useProjectPeople(localId: string) {
  'use no memo'; // The binding is read from localStorage, which the compiler would cache.
  const known = useKnownCloud((s) => s.known);
  const project = known?.projects.find((p) => boundProject(known, p) === localId);
  if (!known || !project) return undefined;
  return { role: project.role, names: known.members[project.membershipId]?.list.map((m) => m.name) ?? [] };
}
