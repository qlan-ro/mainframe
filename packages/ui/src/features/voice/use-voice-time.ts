import { useEffect, useState } from 'react';
import { voiceEngine } from './voice-session';

/** How long voice has run and what it costs, read once a second. */
export function useVoiceTime(): { time: string; cost: string } {
  const [usage, setUsage] = useState(() => voiceEngine.usage());
  useEffect(() => {
    const timer = setInterval(() => setUsage(voiceEngine.usage()), 1_000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.floor(usage.elapsedMs / 1_000);
  return {
    time: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`,
    cost: `$${usage.estimatedCostUsd.toFixed(2)}`,
  };
}
