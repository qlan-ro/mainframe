import type { CredentialGrant } from '@qlan-ro/mainframe-types';
import { placedName } from '@qlan-ro/mainframe-client-core/sessions/view-model/placed-name';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { getChat } from '@/lib/api/chats';
import { projectBots } from '@/lib/api/project-bots';
import { getProjects } from '@/lib/api/projects';

/** Names of the bots, projects and chats that grants point to, by id. */
export type Grantees = ReadonlyMap<string, string>;

export async function loadGrantees(port: number, grants: CredentialGrant[]): Promise<Grantees> {
  if (!grants.length) return new Map();
  const [chats, others] = await Promise.all([chatTitles(port, grants), botsAndProjects(port, grants)]);
  return new Map([...chats, ...others]);
}

/** A chat that is gone keeps the word for it. */
function chatTitles(port: number, grants: CredentialGrant[]) {
  const ids = Array.from(new Set(grants.flatMap(({ chatId }) => chatId ?? [])));
  return Promise.all(
    ids.map(async (id): Promise<[string, string]> => {
      const title = await getChat(port, id).then(
        (chat) => chat.title || 'Untitled session',
        () => 'A deleted session',
      );
      return [id, title];
    }),
  );
}

/** A bot is only listed under its project, so each project is asked. */
async function botsAndProjects(port: number, grants: CredentialGrant[]) {
  const names = new Map<string, string>();
  const projects = await getProjects(port);
  for (const { id, name } of projects) names.set(id, name);
  if (!grants.some(({ grantee }) => grantee.kind === 'bot')) return names;
  const lists = await Promise.allSettled(
    [...projects.map(({ id }) => id), NO_PROJECT].map((id) => projectBots.list(port, id)),
  );
  lists.forEach((list, index) => {
    if (list.status !== 'fulfilled') return;
    for (const bot of list.value.bots) names.set(bot.id, placedName(bot.name, projects[index]?.name));
  });
  return names;
}

export interface GrantHolder {
  id: string;
  name: string;
  /** A chat's title, which reads as a name only in quotes. */
  chat: boolean;
}

/** Who has a grant: the bot, or the one chat of a project it was given to. */
export function grantHolder({ grantee, chatId }: CredentialGrant, names: Grantees): GrantHolder {
  if (grantee.kind === 'every_session') return { id: grantee.id, name: 'Every session', chat: false };
  if (grantee.kind === 'project' && chatId)
    return { id: chatId, name: names.get(chatId) ?? 'Unknown session', chat: true };
  return { id: grantee.id, name: names.get(grantee.id) ?? 'Unknown bot', chat: false };
}

/** What a grant covers, after the name of who has it. */
export function grantScope({ grantee, duration, access, chatId }: CredentialGrant, names: Grantees): string {
  const what = access === 'read' ? 'Read only' : 'Read and write';
  if (grantee.kind === 'every_session') return what;
  if (duration === 'always') return `${what} in every chat`;
  const much = duration === 'once' ? `${what}, one request` : what;
  if (grantee.kind === 'bot') return `${much} in “${names.get(chatId ?? '') ?? 'Unknown chat'}”`;
  const project = names.get(grantee.id);
  return project ? `${much}. A session in the project ${project}` : much;
}
