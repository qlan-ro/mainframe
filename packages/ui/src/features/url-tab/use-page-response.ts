import { useEffect, useState } from 'react';
import { classifyLocalhostUrl, type PreviewHandle } from '@qlan-ro/mainframe-types';

export function usePageResponse(handle: PreviewHandle | null, url: string | null, visible: boolean) {
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setFailed(null);
    if (!handle?.compositesAboveDom || !url) return;
    const timer = setTimeout(() => setFailed(url), 12000);
    const off = handle.onNavigate((address) => {
      if (!/^https?:/.test(address)) return;
      clearTimeout(timer);
      setFailed(null);
    });
    return () => {
      clearTimeout(timer);
      off();
    };
  }, [url, handle, attempt]);
  const retry = () => {
    if (!url || !handle) return;
    setAttempt((n) => n + 1);
    void handle.navigate(url).catch(() => setFailed(url));
  };
  useEffect(() => {
    if (!failed || failed !== url || !visible || !handle || !classifyLocalhostUrl(failed)) return;
    const timer = setInterval(() => void handle.retryIfBlank?.(failed).catch(() => undefined), 4000);
    return () => clearInterval(timer);
  }, [failed, url, visible, handle]);
  return { failed: !!url && url === failed, retry };
}
