import { useEffect, useMemo, useReducer } from 'react';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { placedName } from '@qlan-ro/mainframe-client-core/sessions/view-model/placed-name';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import type { Chat } from '@qlan-ro/mainframe-types';
import { create } from 'zustand';
import { useChatsStore } from '../store/chats';
import { useProjectsStore } from '../store/projects';
import { useServersStore } from '../store/servers';
import { getProjectBots } from './api';

/** A failed read is asked again this much later. */
export const RETRY_MS = 10_000;

export type ListedBot = { name: string; coordinator: boolean };
export type Bots = ReadonlyMap<string, ListedBot>;

/** The bots behind the connected worker's chats, by chat. A chat itself doesn't say that it is one. */
export const useBots = create<{ bots: Bots }>(() => ({ bots: new Map() }));

function readBots(projectId: string, isCurrent: () => boolean) {
  return getProjectBots(projectId).then(({ bots }) => {
    if (!isCurrent()) return;
    const found = bots.flatMap(({ chatId, name, coordinator }) =>
      chatId ? [[chatId, { name, coordinator }] as const] : [],
    );
    if (found.length) useBots.setState((state) => ({ bots: new Map([...state.bots, ...found]) }));
  });
}

/** Reads a project's bots once per connection, and again when a chat of it is new or has a new name. */
export function useLoadBots() {
  const activeId = useServersStore((s) => s.activeId);
  const server = useServersStore(({ status }) => (activeId && status[activeId] === 'connected' ? activeId : ''));
  const chats = useChatsStore((s) => s.chats);
  const projects = useProjectsStore((s) => s.projects);
  const connection = useMemo(() => ({ server, asked: new Set<string>(), open: true }), [server]);
  const [retries, retry] = useReducer((n: number) => n + 1, 0);
  useEffect(() => useBots.setState({ bots: new Map() }), [activeId]);
  useEffect(() => {
    connection.open = true;
    return () => void (connection.open = false);
  }, [connection]);
  useEffect(() => {
    if (!connection.server) return;
    for (const id of [NO_PROJECT, ...projects.map((project) => project.id)]) {
      const keys = chats.filter((chat) => chat.projectId === id).map((c) => `${c.id}:${c.title}`);
      if (keys.every((key) => connection.asked.has(key))) continue;
      keys.forEach((key) => connection.asked.add(key));
      readBots(id, () => connection.open).catch((error: unknown) => {
        // The worker has no bots there: the chats keep their own titles.
        if (error instanceof ApiRequestError && error.status === 404) return;
        setTimeout(() => {
          keys.forEach((key) => connection.asked.delete(key));
          if (connection.open) retry();
        }, RETRY_MS);
      });
    }
  }, [connection, chats, projects, retries]);
}

type Named = Pick<Chat, 'id' | 'title' | 'projectId'>;

/** Names any chat of the connected worker, for a place that isn't grouped by project. */
export function useChatName() {
  const bots = useBots((s) => s.bots);
  const projects = useProjectsStore((s) => s.projects);
  return useMemo(
    () => (chat: Named) => {
      const bot = bots.get(chat.id);
      return bot ? placedName(bot.name, projects.find(({ id }) => id === chat.projectId)?.name) : chat.title;
    },
    [bots, projects],
  );
}
