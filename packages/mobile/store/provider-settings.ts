import { create } from 'zustand';
import type { ProviderConfig } from '@qlan-ro/mainframe-types';

interface ProviderSettingsState {
  /** Per-adapter saved defaults (defaultModel/defaultMode/defaultEffort/feature flags). */
  settings: Record<string, ProviderConfig>;
  setSettings: (settings: Record<string, ProviderConfig>) => void;
}

export const useProviderSettingsStore = create<ProviderSettingsState>((set) => ({
  settings: {},
  setSettings: (settings) => set({ settings }),
}));
