/** The project a chat lands in on a worker: one that is there, or a clone of the repository. */
import type { Project } from '@qlan-ro/mainframe-types';
import type { useClone } from './clone-project';
import type { DestinationClient } from './destinations';

/** `clone` names the repository's project. `into` is the project there that has no code yet and gets it. */
export type Landing = { projectId: string } | { clone: string; folder: string; into?: string };
export type MoveChoice = { adapterId: string } & Landing;

/** A project made from a name or an invitation has no code until a folder is added to it. */
export const lacksCode = ({ kind, git }: Pick<Project, 'kind' | 'git'>) => kind === 'named' && git === false;

interface Shared {
  /** What stands there for the shared project the chat belongs to. */
  linked?: string | null;
  link: (projectId: string) => void;
}

interface Cloning extends Shared {
  clone: ReturnType<typeof useClone>['clone'];
  url: () => Promise<string>;
  signal: AbortSignal;
}

export async function land(
  landing: Landing,
  { moves, projects }: Pick<DestinationClient, 'moves' | 'projects'>,
  { clone, url, signal, linked, link }: Cloning,
): Promise<string> {
  if ('projectId' in landing) return landing.projectId;
  const { clone: name, folder, into } = landing;
  const job = { url: await url(), folder, name, ...(into && { projectId: into }) };
  const projectId = await clone(moves, job, signal);
  if (!into && !(await projects()).some((p) => p.id === linked)) link(projectId);
  return projectId;
}
