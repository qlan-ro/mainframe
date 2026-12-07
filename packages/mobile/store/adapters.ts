import { create } from 'zustand';

import type { AdapterInfo as DaemonAdapter } from '@qlan-ro/mainframe-types';

type AdapterInfo = Pick<DaemonAdapter, 'id' | 'name'> & Partial<Pick<DaemonAdapter, 'capabilities'>>;

interface AdaptersState {
  adapters: AdapterInfo[];
  setAdapters: (adapters: AdapterInfo[]) => void;
}

export const useAdaptersStore = create<AdaptersState>((set) => ({
  adapters: [],
  setAdapters: (adapters) => set({ adapters }),
}));
