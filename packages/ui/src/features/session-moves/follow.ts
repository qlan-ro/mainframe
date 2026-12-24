/** Waiting on a job a worker runs in the background. */
import { useEffect, useRef } from 'react';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';

/** The person closed the dialog, or the offer ended. Nothing to report. */
export class Stopped extends Error {
  override name = 'Stopped';
}

const MISSES = 5;

export function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Stopped());
    const stop = () => {
      clearTimeout(timer);
      reject(new Stopped());
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop);
      resolve();
    }, ms);
    signal.addEventListener('abort', stop, { once: true });
  });
}

/** Reads until `running` says no. A few lost answers in a row are forgiven, a refusal is not. */
export async function follow<T>(
  first: T,
  { read, running, every, signal }: Follow<T>,
  seen: (value: T) => void = () => undefined,
): Promise<T> {
  let value = first;
  let misses = 0;
  while (running(value)) {
    seen(value);
    await pause(every, signal);
    try {
      value = await read();
      misses = 0;
    } catch (error) {
      if (error instanceof ApiRequestError || ++misses >= MISSES) throw error;
    }
  }
  if (signal.aborted) throw new Stopped();
  return value;
}

interface Follow<T> {
  read: () => Promise<T>;
  running: (value: T) => boolean;
  every: number;
  signal: AbortSignal;
}

/** A signal that ends with the component, or earlier through `end`. */
export function useLifetime() {
  const life = useRef(new AbortController());
  useEffect(() => {
    if (life.current.signal.aborted) life.current = new AbortController();
    return () => life.current.abort();
  }, []);
  return { signal: () => life.current.signal, end: () => life.current.abort() };
}
