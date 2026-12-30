/**
 * What each project is called in the app. A project that several workers have keeps one name on
 * all of them, whatever the worker it is opened on calls its own copy.
 */
import type { Project } from '@qlan-ro/mainframe-types';

export const placeKey = (workerId: string, projectId: string) => `${workerId}\n${projectId}`;

let shown: ReadonlyMap<string, string> = new Map();
/** The active worker's projects that go by another name here. */
let renamed: ReadonlyMap<string, { own: string; shown: string }> = new Map();
const listeners = new Set<() => void>();

export const shownProjectName = (workerId: string, { id, name }: Pick<Project, 'id' | 'name'>) =>
  shown.get(placeKey(workerId, id)) ?? name;

/** `names` has the name of every project on every worker, by `placeKey`. */
export function showProjectNames(names: ReadonlyMap<string, string>): void {
  if (names.size === shown.size && [...names].every(([key, name]) => shown.get(key) === name)) return;
  shown = names;
  for (const changed of listeners) changed();
}

export const onProjectNames = (changed: () => void) => void listeners.add(changed);

/** The active worker's projects, as it lists them, under the names the app shows. */
export function underShownNames(workerId: string, projects: readonly Project[]): Project[] {
  const others = new Map<string, { own: string; shown: string }>();
  const named = projects.map((project) => {
    const name = shownProjectName(workerId, project);
    if (name === project.name) return project;
    others.set(project.id, { own: project.name, shown: name });
    return { ...project, name };
  });
  renamed = others;
  return named;
}

/** The active worker's projects under its own names for them again. */
export const underOwnNames = (projects: readonly Project[]): Project[] =>
  projects.map((project) => {
    const other = renamed.get(project.id);
    return other?.shown === project.name ? { ...project, name: other.own } : project;
  });
