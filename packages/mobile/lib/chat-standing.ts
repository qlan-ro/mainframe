/** What decides whether a message is taken in a chat, and who reads it: moves, removed bots and live shares. */
import { MEMBER_LINK } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import type { MoveLink } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { memberName } from '@qlan-ro/mainframe-client-core/api/shared-bot-audience';
import type { BotDirectory, Chat, ChatShareStatus } from '@qlan-ro/mainframe-types';
import { useServersStore } from '../store/servers';
import { getChatShare, getMoveLink, getProjectBots } from './api';
import { useSharedDirectory } from './shared-bots/directory';
import { workerIdentity } from './worker-projects';

export interface ChatStanding {
  /** Why the chat takes no message. */
  readOnly?: string;
  /** Who else reads what is sent. */
  readers?: string;
  bots?: BotDirectory;
}

const ORIGINAL = 'This original is read-only';

/** The paired worker a move link names. One that is offline or disconnected can't be recognised. */
async function pairedWorker(workerId: string, signal: AbortSignal): Promise<string | undefined> {
  const { servers, disconnected } = useServersStore.getState();
  const labels = await Promise.all(
    servers
      .filter(({ id }) => !disconnected.includes(id))
      .map(async (server) => {
        const id = await workerIdentity(server, signal).catch(() => undefined);
        return `worker:${id}` === workerId ? server.label : undefined;
      }),
  );
  return labels.find((label) => label !== undefined);
}

function takenOver(link: MoveLink): string {
  const members = useSharedDirectory.getState().projects.flatMap((entry) => entry.members);
  const name = memberName(members, link.workerId.slice(MEMBER_LINK.length)) ?? 'Someone in the project';
  return `${name} took this chat over · ${ORIGINAL}`;
}

function movedNote({ workerId }: MoveLink, label?: string): string {
  if (label) return `Continued on ${label} · ${ORIGINAL}. Open it from Projects.`;
  const place = workerId.startsWith('workspace:') ? 'a project worker' : 'another worker';
  return `Continued on ${place} · ${ORIGINAL}. Open it in Mainframe on your computer.`;
}

function removedNote(bots: BotDirectory | undefined, chatId: string): string | undefined {
  const bot = bots?.removed?.find((item) => item.chatId === chatId);
  return bot && `${bot.name} was removed. You can still read this conversation.`;
}

function readersOf(share: ChatShareStatus): string | undefined {
  if (share.state !== 'live') return undefined;
  return share.share?.audience === 'selected'
    ? 'The people you share this session with can read what you send.'
    : 'Everyone in the project can read what you send.';
}

type Report = (change: (last: ChatStanding) => ChatStanding) => void;

/** Says at once that the chat went on, and names the worker once one answers to the link. */
async function readMove(chatId: string, report: Report, signal: AbortSignal) {
  const link = await getMoveLink(chatId);
  if (!link) return;
  if (link.workerId.startsWith(MEMBER_LINK)) return report((last) => ({ ...last, readOnly: takenOver(link) }));
  report((last) => ({ ...last, readOnly: last.readOnly ?? movedNote(link) }));
  const label = link.workerId.startsWith('worker:') && (await pairedWorker(link.workerId, signal));
  if (label) report((last) => ({ ...last, readOnly: movedNote(link, label) }));
}

async function readBots({ id, projectId }: ChatRef, report: Report) {
  const bots = await getProjectBots(projectId);
  report((last) => ({ ...last, bots, readOnly: last.readOnly ?? removedNote(bots, id) }));
}

async function readShare({ id, projectId }: ChatRef, report: Report) {
  const share = await getChatShare(projectId, id);
  report((last) => ({ ...last, readers: readersOf(share) }));
}

type ChatRef = Pick<Chat, 'id' | 'projectId'>;

/**
 * Reports each part as it arrives. A move and a removal are final. A part that can't be read changes nothing:
 * an older worker has none of these routes, and a lost connection says nothing new.
 */
export function readChatStanding(chat: ChatRef, report: Report, signal: AbortSignal): void {
  const current: Report = (change) => {
    if (!signal.aborted) report(change);
  };
  for (const part of [readMove(chat.id, current, signal), readBots(chat, current), readShare(chat, current)])
    part.catch((error: unknown) => console.warn('[chat] could not read how the chat stands', error));
}
