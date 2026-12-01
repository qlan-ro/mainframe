/**
 * Opens one of a workflow run's agents in the workspace Agent tab (R13), for the
 * agent rows deep inside the run panel. Absent, the rows have no Open action.
 */
import { createContext, useContext } from 'react';
import type { ViewAgent } from './workflow-agent-view';

export type OpenWorkflowAgent = (agent: ViewAgent) => void;

const Context = createContext<OpenWorkflowAgent | null>(null);
export const WorkflowAgentOpenerProvider = Context.Provider;
export const useWorkflowAgentOpener = () => useContext(Context);
