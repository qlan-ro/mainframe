import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getLiveHtmlUrl } from '@/lib/api/html-previews';
import { PreviewLoading } from './PreviewLoading';

/** The document a call is writing: its page keeps loading, and drawing, until the last of it is written. */
export function LiveHtmlFrame({
  chatId,
  toolCallId,
  title,
  onFailure,
}: {
  chatId: string;
  toolCallId: string;
  title: string;
  onFailure: () => void;
}) {
  const [url, setUrl] = useState<string>();
  const failure = useRef(onFailure);
  useLayoutEffect(() => {
    failure.current = onFailure;
  });
  useEffect(() => {
    const controller = new AbortController();
    void getLiveHtmlUrl(chatId, toolCallId, controller.signal).then(
      (next) => !controller.signal.aborted && setUrl(next),
      () => !controller.signal.aborted && failure.current(),
    );
    return () => controller.abort();
  }, [chatId, toolCallId]);
  return (
    <div className="relative size-full">
      {url ? (
        <iframe
          data-testid="live-html-frame"
          title={title}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          allow=""
          src={url}
          className="size-full border-0 scheme-light [background-color:Canvas]"
        />
      ) : (
        <PreviewLoading />
      )}
    </div>
  );
}
