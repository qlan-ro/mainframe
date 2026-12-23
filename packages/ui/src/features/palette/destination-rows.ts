import type { Project } from '@qlan-ro/mainframe-types';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import type { useDirectoryEntries } from '@/features/projects/bot-directory';
import type { SpotlightRow } from './use-spotlight-results';

/** Where a palette pick can go besides a session: a project's page, or a bot's own chat. */
export interface Destinations {
  projects: readonly Project[];
  bots: ReturnType<typeof useDirectoryEntries>;
  openProject: (projectId: string) => void;
  openBot: (projectId: string, botId: string) => void;
}

const FEW = 5;
const MANY = 10;

/** The chats that belong to a bot. Each is listed once, under the bot or its project. */
export function botChatIds(bots: Destinations['bots']): Set<string> {
  const ids = new Set<string>();
  for (const { data } of bots.values()) for (const bot of data?.bots ?? []) if (bot.chatId) ids.add(bot.chatId);
  return ids;
}

function projectRows({ projects, openProject }: Destinations): SpotlightRow[] {
  return projects.map((project) => ({
    type: 'project',
    id: `project:${project.id}`,
    testid: `search-palette-project-row-${project.id}`,
    title: project.name,
    run: () => openProject(project.id),
  }));
}

function botRows({ projects, bots, openBot }: Destinations): SpotlightRow[] {
  const rows = new Map<string, SpotlightRow>();
  for (const project of projects)
    for (const bot of bots.get(project.id)?.data?.bots ?? []) {
      // The project's own row opens its coordinator. A personal bot is listed in every project.
      if (bot.coordinator || rows.has(bot.id)) continue;
      rows.set(bot.id, {
        type: 'bot',
        id: `bot:${bot.id}`,
        testid: `search-palette-bot-row-${bot.id}`,
        title: bot.name,
        sub: project.name,
        run: () => openBot(project.id, bot.id),
      });
    }
  return [...rows.values()];
}

export function destinationRows(destinations: Destinations, term: string): SpotlightRow[] {
  const query = term.toLowerCase();
  const limit = term ? MANY : FEW;
  return [projectRows(destinations), botRows(destinations)].flatMap((rows) =>
    rows.filter((row) => row.title.toLowerCase().includes(query)).slice(0, limit),
  );
}

/** With nothing typed, the open chat goes last, so Enter switches to another one. */
export function openChatLast(sessions: readonly SessionItem[], chatId: string | undefined): SessionItem[] {
  const isOpen = (session: SessionItem) => chatId != null && (session.remoteId ?? session.id) === chatId;
  return [...sessions.filter((session) => !isOpen(session)), ...sessions.filter(isOpen)];
}
