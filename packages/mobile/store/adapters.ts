import { create } from 'zustand';

import type { AdapterInfo as DaemonAdapter } from '@qlan-ro/mainframe-types';

export type ComposerAdapter = Pick<DaemonAdapter, 'id' | 'name'> &
  Partial<
    Pick<
      DaemonAdapter,
      | 'capabilities'
      | 'installed'
      | 'models'
      | 'modelsRevision'
      | 'catalogSource'
      | 'forkUnavailableReason'
      | 'executableSource'
    >
  >;

interface AdaptersState {
  adapters: ComposerAdapter[];
  /** The provider this worker's settings start new sessions on; null means automatic. */
  defaultId: string | null;
  setAdapters: (adapters: ComposerAdapter[]) => void;
}

export const useAdaptersStore = create<AdaptersState>((set) => ({
  adapters: [],
  defaultId: null,
  setAdapters: (adapters) => set({ adapters }),
}));

/** The provider a new session starts on, chosen as the desktop chooses it. */
export function newSessionAdapterId(): string {
  const { defaultId, adapters } = useAdaptersStore.getState();
  return defaultId ?? adapters.find((a) => a.installed)?.id ?? 'claude';
}
