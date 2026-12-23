import AsyncStorage from '@react-native-async-storage/async-storage';
import type { VoiceMode } from '@qlan-ro/mainframe-types';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

interface VoicePrefs {
  /** The person read what is sent where, and pressed Start. */
  readonly agreed: boolean;
  readonly mode: VoiceMode;
  /** Others read a shared bot's chat, so its words wait for Send unless the person picks Live. */
  readonly sharedMode: VoiceMode;
}

export const useVoicePrefs = create<VoicePrefs>()(
  persist((): VoicePrefs => ({ agreed: false, mode: 'live', sharedMode: 'exact' }), {
    name: 'voice',
    storage: createJSONStorage(() => AsyncStorage),
  }),
);

export const preferredMode = (shared: boolean) => useVoicePrefs.getState()[shared ? 'sharedMode' : 'mode'];
export const rememberMode = (shared: boolean, mode: VoiceMode) =>
  useVoicePrefs.setState(shared ? { sharedMode: mode } : { mode });
