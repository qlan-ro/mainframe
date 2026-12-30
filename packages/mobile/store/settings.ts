import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  sanitizeShowRunningSteps,
  SHOW_RUNNING_STEPS_DEFAULT,
} from '@qlan-ro/mainframe-client-core/transcript/running-steps';

interface SettingsState {
  appearance: 'system' | 'dark' | 'light';
  showRunningSteps: boolean;
  showMentionedFiles: boolean;
  /** "Not now" was the answer to whether this phone should notify. Settings still offers it. */
  notifyLater: boolean;
  setNotifyLater: () => void;
  setAppearance: (appearance: 'system' | 'dark' | 'light') => void;
  setShowRunningSteps: (shown: boolean) => void;
  setShowMentionedFiles: (shown: boolean) => void;
}

let finishSettingsHydration: () => void;
export const settingsHydrated = new Promise<void>((resolve) => {
  finishSettingsHydration = resolve;
});

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      appearance: 'system',
      showRunningSteps: SHOW_RUNNING_STEPS_DEFAULT,
      showMentionedFiles: false,
      notifyLater: false,
      setNotifyLater: () => set({ notifyLater: true }),
      setAppearance: (appearance) => set({ appearance }),
      setShowRunningSteps: (showRunningSteps) => set({ showRunningSteps }),
      setShowMentionedFiles: (showMentionedFiles) => set({ showMentionedFiles }),
    }),
    {
      name: 'mainframe-settings',
      storage: createJSONStorage(() => AsyncStorage),
      version: 1,
      migrate: (persisted) => persisted,
      onRehydrateStorage: () => () => finishSettingsHydration(),
      merge: (persisted, current) => {
        const saved = persisted as Partial<SettingsState> | undefined;
        return {
          ...current,
          appearance: saved?.appearance ?? current.appearance,
          showRunningSteps: sanitizeShowRunningSteps(saved?.showRunningSteps),
          notifyLater: saved?.notifyLater === true,
          showMentionedFiles: saved?.showMentionedFiles === true,
        };
      },
    },
  ),
);
