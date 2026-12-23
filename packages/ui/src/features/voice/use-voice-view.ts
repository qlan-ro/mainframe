import { useEffect, useState, useSyncExternalStore } from 'react';
import type { VoicePhase, VoiceSnapshot } from '@qlan-ro/mainframe-client-core/voice/voice-engine';
import { voiceView, type VoiceView } from './voice-view';

function subscribeOnline(listener: () => void) {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

/** Long enough to read. */
const NOTICE_MS = 8_000;
const TALKING = new Set<VoicePhase>(['listening', 'working', 'speaking', 'muted']);

/** While Live goes on, a notice gives the captions their place back. */
function useNoticeOver({ mode, phase, notice }: VoiceSnapshot): boolean {
  const [over, setOver] = useState<VoiceSnapshot['notice']>(null);
  const passing = mode === 'live' && TALKING.has(phase);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setOver(notice), NOTICE_MS);
    return () => {
      clearTimeout(timer);
      setOver(null);
    };
  }, [notice]);
  return passing && over !== null && over === notice;
}

export function useVoiceView(snapshot: VoiceSnapshot): VoiceView {
  const over = useNoticeOver(snapshot);
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine);
  return voiceView(over ? { ...snapshot, notice: null } : snapshot, online);
}
