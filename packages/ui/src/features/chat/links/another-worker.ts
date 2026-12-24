import { createContext } from 'react';

/** True around text written on another worker: the files and local servers it names aren't on this machine. */
export const FromAnotherWorker = createContext(false);
