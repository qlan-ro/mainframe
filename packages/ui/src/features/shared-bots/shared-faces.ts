import { useMemo } from 'react';
import { faceFromId } from '@qlan-ro/mainframe-client-core/projects/bot-faces';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import type { SidebarBot } from '../projects/sidebar-bots';
import { openDirectConversation, useOpenBot, type OpenBot } from './api';
import { useAllSharedBots } from './bots';
import { useListed, type Listed } from './listed-chats';

const ISSUES = { offline: 'offline', unavailable: 'not in this build' };

function toFace(localId: string, bot: SharedBot, listed: Listed | undefined, open: OpenBot | null): SidebarBot {
  const direct = listed?.own.find((entry) => entry.bot.id === bot.id && entry.kind === 'direct');
  const issue = listed?.issues.find((one) => one.bot.id === bot.id)?.status;
  const answers = direct && !direct.offline;
  const isOpen = open?.localId === localId && open.botId === bot.id;
  return {
    kind: 'bot',
    key: `shared:${bot.id}`,
    title: bot.name,
    face: faceFromId(bot.id),
    state: answers && direct.waiting ? 'needs-you' : answers && direct.running ? 'running' : 'idle',
    offline: !!issue,
    apart: ', shared',
    issue: issue && ISSUES[issue],
    selected: isOpen && (!open.sessionId || open.sessionId === direct?.id),
    open: () => openDirectConversation(localId, bot.id),
  };
}

/** A shared project's bots for the sidebar, by local project. */
export function useSharedFaces(): ReadonlyMap<string, SidebarBot[]> {
  const lists = useAllSharedBots();
  const listed = useListed();
  const open = useOpenBot((s) => s.open);
  return useMemo(
    () =>
      new Map(
        Object.entries(lists).map(([id, { bots }]) => [id, bots.map((bot) => toFace(id, bot, listed[id], open))]),
      ),
    [lists, listed, open],
  );
}
