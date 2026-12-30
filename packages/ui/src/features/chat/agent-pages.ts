/** On the phone a sub-agent or a workflow's agent opens as a page over the transcript, not as a workspace tab. */
import { createContext, useContext, useEffect, useRef } from 'react';
import type { SubagentTarget } from '@/features/workspace-chat/conversation-tabs';
import type { WorkflowAgentTarget } from '@/features/workspace-chat/workflow-agent-tabs';
import type { NativePage } from './native-pages';

export type AgentPageTarget = SubagentTarget | WorkflowAgentTarget;

/** Opens an agent's page. Null where agents open in the workspace. */
export const OpenAgentPage = createContext<((target: AgentPageTarget) => void) | null>(null);

export type AgentPageFacts = Pick<NativePage, 'title' | 'working' | 'stop'>;

/** Set inside an agent's page: takes what its bar and its footer say. */
export const AgentPageBar = createContext<((facts: AgentPageFacts) => void) | null>(null);

export const useOnAgentPage = () => useContext(AgentPageBar) !== null;

/** Tells the page around the caller, if any, how its agent stands. */
export function useAgentPageBar({ title, working = false, stop }: AgentPageFacts) {
  const report = useContext(AgentPageBar);
  const run = useRef(stop?.run);
  useEffect(() => {
    run.current = stop?.run;
  });
  const stoppable = stop !== undefined;
  const busy = stop?.busy === true;
  useEffect(() => {
    report?.({ title, working, ...(stoppable && { stop: { busy, run: () => run.current?.() } }) });
  }, [report, title, working, stoppable, busy]);
}
