import { useCallback, useEffect, useState } from 'react';
import type { ShownPictures } from '@qlan-ro/mainframe-types';
import { useKnownDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { getAttachment } from '@/lib/api/attachments';

export interface KeptPicture {
  src?: string;
  error?: boolean;
  onRetry: () => void;
}

/** One picture the daemon copied when the result was shown. */
function useKeptPicture(chatId: string, id: string): KeptPicture {
  const port = useKnownDaemonPort();
  const [loaded, setLoaded] = useState<{ src?: string; error?: boolean }>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (port === null) return;
    let active = true;
    void getAttachment(port, chatId, id).then(
      ({ mediaType, data }) => active && setLoaded({ src: `data:${mediaType};base64,${data}` }),
      () => active && setLoaded({ error: true }),
    );
    return () => {
      active = false;
    };
  }, [port, chatId, id, attempt]);
  const onRetry = useCallback(() => {
    setLoaded({});
    setAttempt((count) => count + 1);
  }, []);
  return { ...loaded, onRetry };
}

export function useKeptPictures({ chatId, before, after }: ShownPictures) {
  return [
    { ...useKeptPicture(chatId, before), label: 'Before' },
    { ...useKeptPicture(chatId, after), label: 'After' },
  ];
}
