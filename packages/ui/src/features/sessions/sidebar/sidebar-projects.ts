/** One list of projects from every worker. A project that several workers have is one row with several places. */
import type { Project } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';

export interface ProjectPlace {
  workerId: string;
  projectId: string;
  online: boolean;
}

/**
 * Its own `id` is the active worker's when that worker has it, else the first place's. Its `name` is the same
 * whichever worker is active: the shared project's, else the first place's.
 */
export interface SidebarProject extends Project {
  /** Where it is, this Mac first. Absent when only the active worker is known. */
  places?: readonly ProjectPlace[];
  /** The Cloud project it is linked to. */
  cloud?: string;
}

export interface WorkerProjects {
  workerId: string;
  online: boolean;
  projects: readonly Project[];
}

interface Links {
  /** The person confirmed that these are one project. */
  confirmed: (a: ProjectPlace, b: ProjectPlace) => boolean;
  /** `copy` was matched to `original`, which was there first. */
  standsFor: (copy: ProjectPlace, original: ProjectPlace) => boolean;
  cloudOf: (place: ProjectPlace) => string | undefined;
  /** The name members see. */
  sharedName: (cloud: string) => string | undefined;
}

interface Family {
  members: { place: ProjectPlace; project: Project }[];
  cloud?: string;
}

const nameOf = (project: Project) => project.name.trim().toLocaleLowerCase();

function only<T>(items: readonly T[]): T | undefined {
  return items.length === 1 ? items[0] : undefined;
}

/**
 * The family a project belongs to: the same id, a link the person made, or, when
 * nothing says otherwise and only one can be meant, the same name. A name only
 * decides which row it shows in; every session still acts on its own worker.
 */
function familyFor(families: Family[], project: Project, place: ProjectPlace, from: WorkerProjects, links: Links) {
  const cloud = links.cloudOf(place);
  const free = families.filter(({ members }) => !members.some((m) => m.place.workerId === place.workerId));
  const linked = free.find(
    (family) =>
      (cloud !== undefined && family.cloud === cloud) ||
      family.members.some((m) => m.place.projectId === place.projectId || links.confirmed(m.place, place)),
  );
  if (linked) return linked;
  const name = nameOf(project);
  if (from.projects.filter((other) => nameOf(other) === name).length > 1) return undefined;
  return only(
    free.filter(
      (family) => nameOf(family.members[0]!.project) === name && !(cloud && family.cloud && family.cloud !== cloud),
    ),
  );
}

/** A project keeps the name it had before it was matched to one on another worker. */
function nameFor({ members }: Family, { standsFor }: Links): string {
  const original = members.find(({ place }) => !members.some((other) => standsFor(place, other.place)));
  return (original ?? members[0]!).project.name;
}

export function mergeProjects(workers: readonly WorkerProjects[], active: string, links: Links): SidebarProject[] {
  const families: Family[] = [];
  for (const worker of workers) {
    const { workerId, online } = worker;
    // Found first, added after: two projects of one worker can never become one.
    const placed = worker.projects.map((project) => {
      const place = { workerId, projectId: project.id, online };
      return { place, project, family: familyFor(families, project, place, worker, links) };
    });
    for (const { place, project, family } of placed) {
      const target = family && !family.members.some((m) => m.place.workerId === workerId) ? family : undefined;
      if (target) target.members.push({ place, project });
      else families.push({ members: [{ place, project }] });
      const joined = target ?? families[families.length - 1]!;
      joined.cloud ??= links.cloudOf(place);
    }
  }
  return families.map((family) => {
    const { members, cloud } = family;
    const shown = members.find((m) => m.place.workerId === active) ?? members[0]!;
    const name = (cloud && links.sharedName(cloud)) || nameFor(family, links);
    return { ...shown.project, name, places: members.map((m) => m.place), cloud };
  });
}

/** The active worker has it, so its bots, settings and new sessions are at hand. */
export function isHere({ places }: SidebarProject): boolean {
  const active = getActiveDaemon().id;
  return !places || places.some(({ workerId }) => workerId === active);
}

/** Most recent activity first. `latest` is by place, in milliseconds. */
export function sortByActivity(
  projects: readonly SidebarProject[],
  latest: (place: ProjectPlace) => number,
): SidebarProject[] {
  const time = new Map(projects.map((p) => [p.id, Math.max(0, ...(p.places ?? []).map(latest))]));
  return [...projects].sort((a, b) => time.get(b.id)! - time.get(a.id)!);
}
