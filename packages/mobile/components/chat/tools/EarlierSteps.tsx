import { createContext, useContext } from 'react';

/**
 * Lets a subagent card load its earlier steps. A windowed chat can hold a task
 * card only as context for the steps after its floor; opening the card then
 * loads the rest. Absent outside a chat, where a card has nothing to load.
 */
export interface EarlierSteps {
  /** The card is held as context only: steps before the loaded range are missing. */
  isPartial: (taskId: string) => boolean;
  /** Loads the steps down to the card; resolves false when they could not be loaded. */
  load: (taskId: string) => Promise<boolean>;
}

const EarlierStepsContext = createContext<EarlierSteps | undefined>(undefined);
export const EarlierStepsProvider = EarlierStepsContext.Provider;
export const useEarlierSteps = () => useContext(EarlierStepsContext);
