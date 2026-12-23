import type { VoiceMode } from '@qlan-ro/mainframe-types';

const KEY = 'mf:voice';

export interface VoicePrefs {
  /** The person read what is sent where, and pressed Start. */
  readonly agreed: boolean;
  readonly mode: VoiceMode;
}

export function readVoicePrefs(): VoicePrefs {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<VoicePrefs> | null;
    return { agreed: saved?.agreed === true, mode: saved?.mode === 'exact' ? 'exact' : 'live' };
  } catch {
    return { agreed: false, mode: 'live' };
  }
}

export function writeVoicePrefs(change: Partial<VoicePrefs>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readVoicePrefs(), ...change }));
  } catch (error) {
    console.warn('[voice] preferences were not saved', error);
  }
}
