/** Reads which agent sessions of the waiting runs wait for the person. Events tell only of later changes. */
import { useEffect } from 'react';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { getChat } from '@/lib/api/chats';
import type { AutomationRunSummary } from '../contract';
import { useAutomationsStore } from './use-automations-store';

async function readWaitingAgents(port: number, runId: string): Promise<void> {
  const { gateway, noteAgentChat } = useAutomationsStore.getState();
  try {
    const timeline = await gateway.getRunTimeline(runId);
    const asked = timeline.filter((entry) => entry.status === 'waiting' && entry.kind === 'ask_agent');
    const chats = await Promise.all(asked.flatMap(({ chatId }) => (chatId ? [getChat(port, chatId)] : [])));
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
    for (const runId of waiting.split(' ').filter(Boolean)) void readWaitingAgents(port, runId);
  }, [port, waiting]);
  return useAutomationsStore((s) => s.waitingAgents);
}
