import { useEffect, useState } from 'react';

export function useTranscriptDocument(attempt: number) {
  const [document, setDocument] = useState({ attempt: -1, url: '' });
  const [failed, setFailed] = useState(false);
  useEffect(() => {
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
  }, [attempt]);
  return { document: document.attempt === attempt ? document.url : '', failed };
}
