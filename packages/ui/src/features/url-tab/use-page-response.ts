import { useEffect, useState } from 'react';
import { classifyLocalhostUrl, type PreviewHandle } from '@qlan-ro/mainframe-types';

const RETRY_MS = 2000;

/** The app's content policy lets it ask only these. */
const canAsk = (url: string) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(url);

const answers = (url: string, signal: AbortSignal) =>
  fetch(url, { mode: 'no-cors', cache: 'no-store', signal }).then(
    () => true,
    () => false,
  );

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Says early that nothing listens. Asked twice: some servers refuse to be read from here, though the page itself opens. */
async function sayNothingListens(url: string, signal: AbortSignal, onNothing: () => void) {
  if (!canAsk(url) || (await answers(url, signal))) return;
  await pause(1000);
  if (!signal.aborted && !(await answers(url, signal)) && !signal.aborted) onNothing();
}

export function usePageResponse(handle: PreviewHandle | null, url: string | null, visible: boolean) {
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setFailed(null);
    if (!handle?.compositesAboveDom || !url) return;
    const waiting = new AbortController();
    const timer = setTimeout(() => setFailed(url), 12000);
    void sayNothingListens(url, waiting.signal, () => setFailed(url));
    const off = handle.onNavigate((address) => {
      if (!/^https?:/.test(address)) return;
      waiting.abort();
      clearTimeout(timer);
      setFailed(null);
    });
    return () => {
      waiting.abort();
      clearTimeout(timer);
      off();
    };
  }, [url, handle, attempt]);
  const retry = () => {
    if (!url || !handle) return;
    setAttempt((n) => n + 1);
    void handle.navigate(url).catch(() => setFailed(url));
  };
  const reopens = !!url && !!handle?.retryIfBlank && !!classifyLocalhostUrl(url);
  useEffect(() => {
    if (!failed || failed !== url || !visible || !reopens) return;
    const waiting = new AbortController();
    const retryUntilOpen = async () => {
      await pause(RETRY_MS);
      while (!waiting.signal.aborted) {
        if (!canAsk(failed) || (await answers(failed, waiting.signal)))
          if (!waiting.signal.aborted) await handle?.retryIfBlank?.(failed).catch(() => undefined);
        await pause(RETRY_MS);
      }
    };
    void retryUntilOpen();
    return () => waiting.abort();
  }, [failed, url, visible, handle, reopens]);
  return { failed: !!url && url === failed, retry, reopens };
}
