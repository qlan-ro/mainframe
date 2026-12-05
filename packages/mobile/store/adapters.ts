import { create } from 'zustand';

interface AdapterInfo {
  id: string;
  name: string;
  available: boolean;
}

interface AdaptersState {
  adapters: AdapterInfo[];
  setAdapters: (adapters: AdapterInfo[]) => void;
}

export const useAdaptersStore = create<AdaptersState>((set) => ({
  adapters: [],
  setAdapters: (adapters) => set({ adapters }),
}));
