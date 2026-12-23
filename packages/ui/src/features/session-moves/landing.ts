/** The project a chat lands in on a worker: one that is there, or a clone of the repository. */
import type { Project } from '@qlan-ro/mainframe-types';
import type { SessionMovesApi } from '@qlan-ro/mainframe-client-core/api/session-moves';
import type { useClone } from './clone-project';

/** `clone` names the repository's project. `into` is the project there that has no code yet and gets it. */
export type Landing = { projectId: string } | { clone: string; folder: string; into?: string };

/** A project made from a name or an invitation has no code until a folder is added to it. */
export const lacksCode = ({ kind, git }: Pick<Project, 'kind' | 'git'>) => kind === 'named' && git === false;

export interface Clones {
  clone: ReturnType<typeof useClone>['clone'];
  moves: SessionMovesApi;
  url: () => Promise<string>;
  signal: AbortSignal;
  /** Told of a project the clone made, so it can stand for the shared one there. */
  made: (projectId: string) => void;
}

export async function land(landing: Landing, { clone, moves, url, signal, made }: Clones): Promise<string> {
  if ('projectId' in landing) return landing.projectId;
  const { clone: name, folder, into } = landing;
  const job = { url: await url(), folder, name, ...(into && { projectId: into }) };
  const projectId = await clone(moves, job, signal);
  if (!into) made(projectId);
  return projectId;
}
