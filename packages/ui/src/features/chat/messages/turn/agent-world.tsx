/**
 * What the chat a transcript is of knows of its agents: the evidence the Agent
 * tab reads (`workspace-chat/agent-status`), so a call's row says what its tab
 * does (T1c). Without a provider nothing is known, and no agent reads as running.
 */
import { createContext, useContext, useMemo } from 'react';
import { taskStop, useTaskStops } from '@/features/session-panel/task-stop';
import { backgroundStopKey, useStop } from '@/features/session-panel/use-stop';
import { ownTasks, stoppableTask } from '@/features/workspace-chat/agent-status';
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { readAgentWork, type AgentWork, type AgentWorld } from './agent-work';
import { useTranscriptScope } from './transcript-scope';

const UNKNOWN: AgentWorld = { runs: false, tasks: null, live: false };
const Context = createContext<AgentWorld>(UNKNOWN);
export const useAgentWorldContext = () => useContext(Context);
export const AgentWorldProvider = Context.Provider;

/** How a sub-agent's call stands in the transcript around it. */
export function useAgentWork(part: ToolPart): AgentWork {
  const { pendingToolIds, live = true } = useTranscriptScope();
  const world = useContext(Context);
  const partLive = live && !world.over?.has(part.toolCallId);
  return useMemo(() => readAgentWork(part, pendingToolIds, partLive, world), [part, pendingToolIds, partLive, world]);
}

/** Stop for a sub-agent's row: the same task, by the same route, as its tab's (W8). */
export function useAgentStop(toolCallId: string, title: string) {
  const { chatId } = useTranscriptScope();
  const { tasks, live, adapterId } = useContext(Context);
  useTaskStops(adapterId);
  const task = chatId === undefined ? undefined : stoppableTask(ownTasks(tasks, toolCallId), live, adapterId);
  return useStop(title, task && taskStop(adapterId, chatId!, task), backgroundStopKey(chatId, task));
}

export type { AgentWorld } from './agent-work';
