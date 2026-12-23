import type { CredentialGrant } from '@qlan-ro/mainframe-types';
import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { projectBots } from '@/lib/api/project-bots';
import { getProjects } from '@/lib/api/projects';

/** Grantee id to name. A bot is only listed under its project, so each project is asked. */
export type Grantees = ReadonlyMap<string, string>;

export async function loadGrantees(port: number, grants: CredentialGrant[]): Promise<Grantees> {
  const names = new Map<string, string>();
  if (!grants.length) return names;
  const projects = await getProjects(port);
  for (const { id, name } of projects) names.set(id, name);
  if (!grants.some(({ grantee }) => grantee.kind === 'bot')) return names;
  const lists = await Promise.allSettled(
    [...projects.map(({ id }) => id), MY_WORK].map((id) => projectBots.list(port, id)),
  );
  for (const list of lists)
    if (list.status === 'fulfilled') for (const bot of list.value.bots) names.set(bot.id, bot.name);
  return names;
}

export function granteeName({ grantee }: CredentialGrant, names: Grantees): string {
  return names.get(grantee.id) ?? (grantee.kind === 'bot' ? 'Unknown bot' : 'Unknown project');
}

/** What a grant covers, after the name of who has it. `chat` is the title of its chat. */
export function grantScope({ duration, access }: CredentialGrant, chat: string): string {
  const what = access === 'read' ? 'Read only' : 'Read and write';
  if (duration === 'always') return `${what} in every chat`;
  return duration === 'once' ? `${what}, one request in “${chat}”` : `${what} in “${chat}”`;
}
