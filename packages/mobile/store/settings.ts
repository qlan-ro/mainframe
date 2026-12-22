import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  sanitizeShowRunningSteps,
  SHOW_RUNNING_STEPS_DEFAULT,
} from '@qlan-ro/mainframe-client-core/transcript/running-steps';

interface SettingsState {
  notifications: {
    permissions: boolean;
    questions: boolean;
    plans: boolean;
    errors: boolean;
    taskComplete: boolean;
    sessionStarted: boolean;
  };
  liveActivity: boolean;
  appearance: 'system' | 'dark' | 'light';
  showRunningSteps: boolean;
  showMentionedFiles: boolean;
  setNotification: (key: string, enabled: boolean) => void;
  setLiveActivity: (enabled: boolean) => void;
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
      notifications: {
        permissions: true,
        questions: true,
        plans: true,
        errors: true,
        taskComplete: true,
        sessionStarted: false,
      },
      liveActivity: true,
      appearance: 'dark',
      showRunningSteps: SHOW_RUNNING_STEPS_DEFAULT,
      showMentionedFiles: false,
      setNotification: (key, enabled) =>
        set((s) => ({
          notifications: { ...s.notifications, [key]: enabled },
        })),
      setLiveActivity: (liveActivity) => set({ liveActivity }),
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
          notifications: { ...current.notifications, ...saved?.notifications },
          appearance: saved?.appearance ?? current.appearance,
          liveActivity: saved?.liveActivity ?? current.liveActivity,
          showRunningSteps: sanitizeShowRunningSteps(saved?.showRunningSteps),
          showMentionedFiles: saved?.showMentionedFiles === true,
        };
      },
    },
  ),
);
