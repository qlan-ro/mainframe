import { useSyncExternalStore } from 'react';
import type { VoiceSnapshot } from '@qlan-ro/mainframe-client-core/voice/voice-engine';
import { voiceView, type VoiceView } from './voice-view';

function subscribeOnline(listener: () => void) {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

export function useVoiceView(snapshot: VoiceSnapshot): VoiceView {
  return voiceView(
    snapshot,
    useSyncExternalStore(subscribeOnline, () => navigator.onLine),
  );
}
