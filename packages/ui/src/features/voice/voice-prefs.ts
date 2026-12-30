import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { guardedStorage } from '@/lib/guarded-storage';

export interface VoicePrefs {
  /** The person read what is sent where, and pressed Start. */
  readonly agreed: boolean;
  /** The system voice, by its URI. Null is the computer's own choice. */
  readonly voice: string | null;
  /** Its speed, where 1 is normal. */
  readonly rate: number;
}

export const VOICE_DEFAULTS: VoicePrefs = { agreed: false, voice: null, rate: 1 };

export const useVoicePrefs = create<VoicePrefs>()(
  persist((): VoicePrefs => VOICE_DEFAULTS, { name: 'mf:voice', storage: guardedStorage() }),
);
