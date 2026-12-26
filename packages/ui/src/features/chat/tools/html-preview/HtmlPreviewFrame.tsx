import { StateRow } from '@/features/shared/StateRow';
import { useEffect, useRef, useState } from 'react';
import { BodyNote } from '../bodies/Surface';

const PREVIEW_READY_TIMEOUT_MS = 15_000;

interface FrameProps {
  url: string;
  title: string;
  testId: string;
  height: number;
  onRetry?: () => void;
  onHeight: (height: number) => void;
}

export function HtmlPreviewFrame({ url, title, testId, height, onHeight, onRetry }: FrameProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    const readyTimeout = setTimeout(() => setUnavailable(true), PREVIEW_READY_TIMEOUT_MS);
    let pending: ReturnType<typeof setTimeout> | undefined;
    let nextHeight = 320;
    const receive = (event: MessageEvent<unknown>) => {
      if (!frame.current?.contentWindow || event.source !== frame.current.contentWindow) return;
      const data = event.data;
      if (!data || typeof data !== 'object' || !('type' in data) || data.type !== 'mainframe-preview-height') return;
      if (!('height' in data) || typeof data.height !== 'number' || !Number.isFinite(data.height)) return;
      clearTimeout(readyTimeout);
      nextHeight = Math.max(320, Math.min(640, Math.ceil(data.height)));
      pending ??= setTimeout(() => {
        pending = undefined;
        onHeight(nextHeight);
      }, 100);
    };
    window.addEventListener('message', receive);
    return () => {
      window.removeEventListener('message', receive);
      clearTimeout(readyTimeout);
      clearTimeout(pending);
    };
  }, [onHeight]);
  if (unavailable)
    return onRetry ? (
      <StateRow
        state="failed"
        message="Couldn’t show the preview"
        reason="The page didn’t answer"
        onRetry={onRetry}
        testId={`${testId}-retry`}
      />
    ) : (
      <BodyNote>Couldn’t show the preview.</BodyNote>
    );
  return (
    <iframe
      ref={frame}
      data-testid={testId}
      title={title}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      allow=""
      src={url}
      className="block w-full border-0 bg-transparent"
      style={{ height }}
    />
  );
}
