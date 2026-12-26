import type { VoiceMode } from '@qlan-ro/mainframe-types';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { guardedStorage } from '@/lib/guarded-storage';

export interface VoicePrefs {
  /** The person read what is sent where, and pressed Start. */
  readonly agreed: boolean;
  readonly mode: VoiceMode;
  /** Others read a shared bot's chat, so its words wait for Send unless the person picks Live. */
  readonly sharedMode: VoiceMode;
  /** The system voice, by its URI. Null is the computer's own choice. */
  readonly voice: string | null;
  /** Its speed, where 1 is normal. */
  readonly rate: number;
}

export const VOICE_DEFAULTS: VoicePrefs = { agreed: false, mode: 'live', sharedMode: 'exact', voice: null, rate: 1 };

export const useVoicePrefs = create<VoicePrefs>()(
  persist((): VoicePrefs => VOICE_DEFAULTS, { name: 'mf:voice', storage: guardedStorage() }),
);

export const preferredMode = (shared: boolean) => useVoicePrefs.getState()[shared ? 'sharedMode' : 'mode'];
export const rememberMode = (shared: boolean, mode: VoiceMode) =>
  useVoicePrefs.setState(shared ? { sharedMode: mode } : { mode });
