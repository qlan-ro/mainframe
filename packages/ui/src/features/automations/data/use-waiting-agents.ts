/** Reads which agent sessions of the waiting runs wait for the person. Events tell only of later changes. */
import { useEffect } from 'react';
import { reseedOnReconnect } from '@/app/reseed-on-reconnect';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { getChat } from '@/lib/api/chats';
import { daemonWs } from '@/lib/daemon/ws-client';
import type { AutomationRunSummary } from '../contract';
import { useAutomationsStore } from './use-automations-store';

async function readWaitingAgents(port: number, runId: string): Promise<void> {
  const { gateway, noteAgentChat, waitingAgents } = useAutomationsStore.getState();
  try {
    const timeline = await gateway.getRunTimeline(runId);
    const agents = timeline.flatMap(({ kind, chatId, status }) =>
      kind === 'ask_agent' && chatId && (status === 'waiting' || chatId in waitingAgents) ? [chatId] : [],
    );
    const chats = await Promise.all(agents.map((chatId) => getChat(port, chatId)));
    chats.forEach(noteAgentChat);
  } catch (err) {
    console.warn('[automations/use-waiting-agents] failed to read a waiting run', err);
  }
}

export function useWaitingAgents(runs: AutomationRunSummary[]): Record<string, string> {
  const port = useDaemonPort();
  const waiting = runs
    .filter((run) => run.status === 'waiting')
    .map((run) => run.id)
    .join(' ');
  useEffect(() => {
    const read = () => {
      for (const runId of waiting.split(' ').filter(Boolean)) void readWaitingAgents(port, runId);
    };
    read();
    return reseedOnReconnect(daemonWs, read);
  }, [port, waiting]);
  return useAutomationsStore((s) => s.waitingAgents);
}
