/** What automations did since yesterday, and which of their agents ask the person something. */
import { useEffect } from 'react';
import { create } from 'zustand';
import type { Chat } from '@qlan-ro/mainframe-types';
import { reseedOnReconnect } from '@/app/reseed-on-reconnect';
import { useKnownDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { getChat } from '@/lib/api/chats';
import { sameWorkerCheck } from '@/lib/daemon/active-daemon';
import { daemonWs } from '@/lib/daemon/ws-client';
import type { AutomationNews } from '../contract';
import { useAutomationsStore } from './use-automations-store';

/** An agent of a run, waiting for a permission or an answer. */
export interface AskingAgent {
  chatId: string;
  automationName: string;
  projectId: string | null;
  reason?: Chat['waitingReason'];
  text?: string;
}

interface NewsState {
  news: AutomationNews[];
  asking: AskingAgent[];
  markSeen: (automationId: string) => Promise<void>;
}

const NOTHING = { news: [], asking: [] };
let latest = 0;

export const useAutomationNews = create<NewsState>((set) => ({
  ...NOTHING,
  markSeen: async (automationId) => {
    latest++;
    set((s) => ({ news: s.news.filter((row) => row.automationId !== automationId) }));
    try {
      await useAutomationsStore.getState().gateway.markNewsSeen(automationId);
    } catch (err) {
      console.warn('[automations/use-automation-news] failed to mark as seen', err);
    }
  },
}));

export function resetAutomationNews(): void {
  latest++;
  useAutomationNews.setState(NOTHING);
}

async function load(port: number): Promise<void> {
  const mine = ++latest;
  const here = sameWorkerCheck();
  try {
    const { news, waiting } = await useAutomationsStore.getState().gateway.getNews();
    const agents = waiting.flatMap(({ chatIds, ...run }) => chatIds.map((chatId) => ({ ...run, chatId })));
    const chats = await Promise.all(agents.map(({ chatId }) => getChat(port, chatId).catch(() => null)));
    if (mine !== latest || !here()) return;
    const asking = agents.flatMap(({ chatId, automationName, projectId }, i): AskingAgent[] => {
      const chat = chats[i];
      if (chat?.displayStatus !== 'waiting') return [];
      return [{ chatId, automationName, projectId, reason: chat.waitingReason, text: chat.waitingText }];
    });
    useAutomationNews.setState({ news, asking });
  } catch (err) {
    console.warn('[automations/use-automation-news] failed to load', err);
  }
}

/** A run that was missed sends no event, so this also looks every minute. */
const LOOK_AGAIN_MS = 60_000;

/** Mount once. */
export function useLoadAutomationNews(): void {
  const port = useKnownDaemonPort();
  useEffect(() => {
    if (!port) return;
    const read = () => void load(port);
    read();
    const timer = setInterval(read, LOOK_AGAIN_MS);
    const offReconnect = reseedOnReconnect(daemonWs, read);
    const offEvents = daemonWs.onEvent((event) => {
      if (event.type === 'automation.completed') read();
      if (event.type !== 'chat.updated' || !event.chat.automationRunId) return;
      const { id, displayStatus } = event.chat;
      const known = useAutomationNews.getState().asking.some(({ chatId }) => chatId === id);
      if (known !== (displayStatus === 'waiting')) read();
    });
    return () => {
      clearInterval(timer);
      offReconnect();
      offEvents();
    };
  }, [port]);
}
