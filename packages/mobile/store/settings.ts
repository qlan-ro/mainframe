import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';

/** How a turn's steps read in the transcript. Detailed is every card; Compact is one row per step. */
export type TranscriptMode = 'detailed' | 'compact';
export const DEFAULT_TRANSCRIPT_MODE: TranscriptMode = 'detailed';

/** An old or malformed saved value selects the default; it never throws the rest of the settings away. */
export function parseTranscriptMode(value: unknown): TranscriptMode {
  return value === 'compact' || value === 'detailed' ? value : DEFAULT_TRANSCRIPT_MODE;
}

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
  transcript: TranscriptMode;
  sharedTranscript: boolean;
  setSharedTranscript: (enabled: boolean) => void;
  setNotification: (key: string, enabled: boolean) => void;
  setLiveActivity: (enabled: boolean) => void;
  setAppearance: (appearance: 'system' | 'dark' | 'light') => void;
  setTranscript: (transcript: TranscriptMode) => void;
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
      transcript: DEFAULT_TRANSCRIPT_MODE,
      sharedTranscript: true,
      setSharedTranscript: (sharedTranscript) => set({ sharedTranscript }),
      setNotification: (key, enabled) =>
        set((s) => ({
          notifications: { ...s.notifications, [key]: enabled },
        })),
      setLiveActivity: (liveActivity) => set({ liveActivity }),
      setAppearance: (appearance) => set({ appearance }),
      setTranscript: (transcript) => set({ transcript: parseTranscriptMode(transcript) }),
    }),
    {
      name: 'mainframe-settings',
      storage: createJSONStorage(() => AsyncStorage),
      version: 1,
      onRehydrateStorage: () => () => finishSettingsHydration(),
      migrate: (persisted, version) =>
        version < 1 ? { ...(persisted as Partial<SettingsState>), sharedTranscript: true } : persisted,
      merge: (persisted, current) => ({
        ...current,
        ...(persisted as Partial<SettingsState> | undefined),
        sharedTranscript: (persisted as Partial<SettingsState> | undefined)?.sharedTranscript !== false,
        transcript: parseTranscriptMode((persisted as Partial<SettingsState> | undefined)?.transcript),
      }),
    },
  ),
);
