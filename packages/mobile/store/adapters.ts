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
  setAdapters: (adapters: ComposerAdapter[]) => void;
}

export const useAdaptersStore = create<AdaptersState>((set) => ({
  adapters: [],
  setAdapters: (adapters) => set({ adapters }),
}));
