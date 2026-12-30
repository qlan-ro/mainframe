import { ArtifactTabContext, tabComments } from '../artifact-library/tab-context';
import { useContext, useEffect, useRef, useState } from 'react';
import { errorMessage } from '@/features/artifact-library/draft-files';
import { transientCloudFailure } from '@/features/cloud/transient';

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

/** Reads again on `retry`. What was read stays when Cloud can't be reached, and goes when Cloud refuses. */
export function useRead<T>(load: () => Promise<T>, live = false) {
  const [result, setResult] = useState<{ load: typeof load; value?: T; error?: string }>();
  const [attempt, retry] = useState(0);
  const refresh = useRef<() => void>(null);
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
            if (!current) return;
            const message = errorMessage(error, 'Couldn’t load from Cloud.');
            const keep = transientCloudFailure(error);
            setResult((last) => ({
              load,
              value: keep && last?.load === load ? last.value : undefined,
              error: message,
            }));
          },
        )
        .finally(() => {
          running = false;
        });
    }
    refresh.current = fetchLatest;
    fetchLatest();
    return () => {
      current = false;
      refresh.current = null;
    };
  }, [load, attempt]);
  useEffect(() => {
    if (!live) return;
    const read = () => refresh.current?.();
    if (!document.hidden) read();
    return pollWhileVisible(read);
  }, [live]);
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
      setError(errorMessage(error, 'Couldn’t complete the action.'));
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

/** A comment being written. It lives above the views, so the page and the comments can be read in turn. */
export function useCommentDraft(onDirtyChange: (dirty: boolean) => void, key: string) {
  const tab = useContext(ArtifactTabContext);
  const [body, update] = useState(() => {
    const saved = tab && tabComments.get(tab);
    return saved?.key === key ? saved.body : '';
  });
  function setBody(text: string) {
    if (tab) tabComments.set(tab, { key, body: text });
    update(text);
  }
  const ids = useRequestIds();
  const dirty = body.trim() !== '';
  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);
  return { body, setBody, ids };
}

export type CommentDraft = ReturnType<typeof useCommentDraft>;
