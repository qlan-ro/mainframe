import { useEffect, useState } from 'react';

export function useTranscriptDocument(attempt: number, enabled: boolean) {
  const [document, setDocument] = useState({ attempt: -1, url: '' });
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    setFailed(false);
    let active = true;
    import('../../../lib/transcript-assets')
      .then(({ transcriptDocument }) => transcriptDocument())
      .then(
        (url) => {
          if (active) setDocument({ attempt, url });
        },
        () => {
          if (active) setFailed(true);
        },
      );
    return () => {
      active = false;
    };
  }, [attempt, enabled]);
  return { document: enabled && document.attempt === attempt ? document.url : '', failed };
}
