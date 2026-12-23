import { useEffect, useRef, useState } from 'react';
import { errorMessage } from '@/features/artifact-library/draft-files';

/** Repeats `refresh` every 15 s and when the window returns, but not while it is hidden. */
export function pollWhileVisible(refresh: () => void) {
  function visible() {
    if (!document.hidden) refresh();
  }
  const timer = window.setInterval(visible, 15000);
  window.addEventListener('focus', visible);
  document.addEventListener('visibilitychange', visible);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener('focus', visible);
    document.removeEventListener('visibilitychange', visible);
  };
}

export function useRead<T>(load: () => Promise<T>, live = false) {
  const [result, setResult] = useState<{ load: typeof load; value?: T; error?: string }>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let current = true;
    let running = false;
    function fetchLatest() {
      if (running) return;
      running = true;
      void load()
        .then(
          (value) => {
            if (current) setResult({ load, value });
          },
          (error: unknown) => {
            if (current) setResult({ load, error: errorMessage(error, 'Could not load from Cloud.') });
          },
        )
        .finally(() => {
          running = false;
        });
    }
    fetchLatest();
    const stop = live ? pollWhileVisible(fetchLatest) : undefined;
    return () => {
      current = false;
      stop?.();
    };
  }, [load, attempt, live]);
  return { ...(result?.load === load ? result : {}), retry: () => retry((n) => n + 1) };
}

export function useAction() {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (error) {
      setError(errorMessage(error, 'Could not complete the action.'));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { run, busy, error };
}

export function useRequestIds() {
  const ids = useRef(new Map<string, string>());
  return {
    id(key: string) {
      const existing = ids.current.get(key) ?? crypto.randomUUID();
      ids.current.set(key, existing);
      return existing;
    },
    clear(key: string) {
      ids.current.delete(key);
    },
  };
}
