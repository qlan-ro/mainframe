import { useEffect, useState } from 'react';

const TICK_MS = 15_000;

/** "38 s", "12 min", "2 h 5 min". */
export function howLong(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** Without a time in the first minute, and for a start nobody saw. */
export function runningFor(ms: number): string {
  return ms < 60_000 ? 'running' : `running ${howLong(ms)}`;
}

/** Milliseconds since a start, kept up to date while there is one. */
export function useSince(start: number | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (start === undefined) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [start]);
  return start === undefined ? 0 : now - start;
}
