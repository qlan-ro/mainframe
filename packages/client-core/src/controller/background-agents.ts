import type { ChatThreadState } from './chat-thread-state';

type BackgroundTask = ChatThreadState['backgroundTasks'][string];

/** The background work that holds a queued message: agents and workflows, never a command or a monitor. */
export const isAgentTask = ({ kind }: Pick<BackgroundTask, 'kind'>) => kind === 'agent' || kind === 'workflow';

export function backgroundAgentsWork({ backgroundTasks }: Pick<ChatThreadState, 'backgroundTasks'>): boolean {
  return Object.values(backgroundTasks).some(isAgentTask);
}
