import { create } from 'zustand';
import type {
  ComputerUseConfig,
  ProviderConfig,
  GeneralConfig,
  GeneralConfigPatch,
  NotificationConfig,
} from '@qlan-ro/mainframe-types';
import { GENERAL_DEFAULTS } from '@qlan-ro/mainframe-types';

export type SettingsTab =
  | 'general'
  | 'account'
  | 'chat'
  | 'voice'
  | 'providers'
  | 'keybindings'
  | 'notifications'
  | 'remote-access'
  | 'history'
  | 'computer-use'
  | 'credentials';

interface SettingsState {
  search: string;
  activeTab: SettingsTab;
  selectedProvider: string | null;
  providers: Record<string, ProviderConfig>;
  general: GeneralConfig;
  /** `general` is the active worker's own, not the defaults that stand in until it answers. */
  generalLoaded: boolean;
  loading: boolean;
  setActiveTab: (tab: SettingsTab) => void;
  setSelectedProvider: (id: string | null) => void;
  setProviderConfig: (adapterId: string, config: ProviderConfig) => void;
  loadProviders: (providers: Record<string, ProviderConfig>) => void;
  loadGeneral: (general: GeneralConfigPatch) => void;
  patchGeneral: (patch: GeneralConfigPatch) => void;
  setLoading: (loading: boolean) => void;
  setNotifications: (notifications: NotificationConfig) => void;
}

function mergeComputerUse(current: ComputerUseConfig, patch: GeneralConfigPatch['computerUse']): ComputerUseConfig {
  const { enabled = current.enabled, model = current.model } = patch ?? {};
  return { enabled, ...(model && { model }) };
}

function mergeGeneral(current: GeneralConfig, patch: GeneralConfigPatch): GeneralConfig {
  return {
    ...current,
    ...patch,
    computerUse: mergeComputerUse(current.computerUse, patch.computerUse),
    idleCompaction: { ...current.idleCompaction, ...patch.idleCompaction },
    historyRelease: { ...current.historyRelease, ...patch.historyRelease },
    notifications: {
      chat: { ...current.notifications.chat, ...patch.notifications?.chat },
      permission: { ...current.notifications.permission, ...patch.notifications?.permission },
      other: { ...current.notifications.other, ...patch.notifications?.other },
    },
  };
}

export const useSettingsStore = create<SettingsState>((set) => ({
  search: '',
  activeTab: 'general',
  selectedProvider: null,
  providers: {},
  general: structuredClone(GENERAL_DEFAULTS),
  generalLoaded: false,
  loading: false,
  setActiveTab: (tab) => set({ activeTab: tab, search: '' }),
  setSelectedProvider: (id) => set({ selectedProvider: id }),
  setProviderConfig: (adapterId, config) => set((s) => ({ providers: { ...s.providers, [adapterId]: config } })),
  loadProviders: (providers) => set({ providers }),
  loadGeneral: (general) => set({ general: mergeGeneral(GENERAL_DEFAULTS, general), generalLoaded: true }),
  patchGeneral: (patch) => set((s) => ({ general: mergeGeneral(s.general, patch) })),
  setLoading: (loading) => set({ loading }),
  setNotifications: (notifications) => set((s) => ({ general: { ...s.general, notifications } })),
}));
