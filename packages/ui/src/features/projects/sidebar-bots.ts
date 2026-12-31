/** The bots the sidebar shows as faces, each with what goes on in its own chat. */
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { faceFromId } from '@qlan-ro/mainframe-client-core/projects/bot-faces';
import type { BotFace } from '@qlan-ro/mainframe-types';
import { workerInSentence } from '@/lib/daemon/local-target';
import { isWorkspace } from '@/lib/daemon/workspace';
import type { WorkerBot, WorkerEntry } from '../sessions/runtime/worker-sessions';
import type { ProjectPlace, SidebarProject } from '../sessions/sidebar/sidebar-projects';
import type { SessionItem } from '../sessions/view-model/chat-to-thread-custom';
import { stateOf, type RowBase } from './project-tree';

export interface SidebarBot extends RowBase {
  kind: 'bot';
  face: BotFace;
  /** Its chat is the open one. */
  selected: boolean;
  /** What tells it from the others: its worker beside a bot of the same name, or that it is shared. */
  apart?: string;
  /** Why it can't answer now. */
  issue?: string;
  /** Its own chat on a worker of this person, once it has one. */
  session?: { workerId: string; item: SessionItem };
  open: () => void;
}

const STATES = { 'needs-you': 'needs you', running: 'working', unread: 'unread', idle: undefined };

/** The name shown when the face is pointed at. */
export const botLabel = ({ title, apart, issue }: SidebarBot) =>
  [title + (apart ?? ''), issue].filter(Boolean).join(', ');
/** The name read out, which also says what the dot or the shimmer does. */
export const botSays = (bot: SidebarBot) => [botLabel(bot), STATES[bot.state]].filter(Boolean).join(', ');

const URGENT = ['needs-you', 'unread'] as const;
export const mostUrgent = (bots: readonly SidebarBot[]) => URGENT.find((state) => bots.some((b) => b.state === state));

export interface BotSources {
  workers: Readonly<Record<string, WorkerEntry>>;
  /** Every worker, in an order that never depends on the active one. */
  order: readonly string[];
  active: string;
  isUnread: (workerId: string, item: SessionItem) => boolean;
  isOpen: (workerId: string, chatId: string) => boolean;
  labelOf: (workerId: string) => string;
  open: (workerId: string, bot: WorkerBot) => void;
}

function botsAt(from: BotSources, { workerId, projectId }: Pick<ProjectPlace, 'workerId' | 'projectId'>): SidebarBot[] {
  const entry = from.workers[workerId];
  if (!entry) return [];
  const own = Object.values(entry.bots).filter((bot) => bot.projectId === projectId && !bot.coordinator);
  return own.map((bot) => {
    const item = entry.items.find(({ id }) => id === bot.chatId);
    return {
      kind: 'bot',
      key: `${workerId}:${bot.id}`,
      title: bot.name,
      // The row shows no name, so an empty place would say nothing.
      face: bot.face ?? faceFromId(bot.id),
      state: item && entry.online ? stateOf(item, from.isUnread(workerId, item)) : 'idle',
      offline: !entry.online,
      apart: ` on ${workerInSentence(from.labelOf(workerId))}`,
      issue: entry.online ? undefined : 'offline',
      selected: !!bot.chatId && from.isOpen(workerId, bot.chatId),
      session: item && { workerId, item },
      open: () => from.open(workerId, bot),
    };
  });
}

/** A name that says enough by itself needs no worker, unless that worker is away. */
function named(bots: readonly SidebarBot[]): SidebarBot[] {
  const alone = ({ title }: SidebarBot) => bots.filter((other) => other.title === title).length === 1;
  return bots.map((bot) => (bot.offline || !alone(bot) ? bot : { ...bot, apart: undefined }));
}

/** By project, wherever it is. The ones without a project are under `NO_PROJECT`. */
export function sidebarBots(projects: readonly SidebarProject[], from: BotSources): Map<string, SidebarBot[]> {
  const loose = from.order.filter((id) => !isWorkspace(id)).map((workerId) => ({ workerId, projectId: NO_PROJECT }));
  const placesOf = ({ id, places }: SidebarProject) => places ?? [{ workerId: from.active, projectId: id }];
  return new Map(
    [[NO_PROJECT, loose] as const, ...projects.map((project) => [project.id, placesOf(project)] as const)].map(
      ([id, places]) => [id, named(places.flatMap((place) => botsAt(from, place)))],
    ),
  );
}
