import { useContext, useEffect, useRef, useState } from 'react';
import type { HtmlPreviewRef } from '@qlan-ro/mainframe-types';
import { getHtmlPreviewUrl } from '@/lib/api/html-previews';
import { ApiRequestError } from '@/lib/api/http';
import { ConversationVisibility } from '../../runtime/conversation-visibility';
import { BodyNote } from '../bodies/Surface';
import { HtmlPreviewFrame } from './HtmlPreviewFrame';
import { usePreviewVisibility } from './use-preview-visibility';

interface BodyProps {
  chatId: string | undefined;
  toolCallId: string;
  reference: HtmlPreviewRef;
  testId: string;
}

export function HtmlPreviewBody(props: BodyProps) {
  const { chatId, toolCallId, reference } = props;
  const active = useContext(ConversationVisibility);
  if (!chatId) {
    return <BodyNote>This preview is no longer available.</BodyNote>;
  }
  if (typeof IntersectionObserver === 'undefined' || typeof HTMLIFrameElement === 'undefined') {
    return <BodyNote>Interactive previews aren’t available here.</BodyNote>;
  }
  if (!active) return null;
  return <VisiblePreview key={JSON.stringify([chatId, toolCallId, reference.previewId])} {...props} chatId={chatId} />;
}

function VisiblePreview(props: BodyProps & { chatId: string }) {
  const slot = useRef<HTMLDivElement>(null);
  const visible = usePreviewVisibility(slot);
  const [height, setHeight] = useState(320);
  return (
    <div ref={slot} style={{ minHeight: height }} data-testid={`${props.testId}-slot`}>
      {visible && <FetchedPreview {...props} height={height} onHeight={setHeight} />}
    </div>
  );
}

function FetchedPreview({
  chatId,
  toolCallId,
  reference,
  testId,
  height,
  onHeight,
}: BodyProps & { chatId: string; height: number; onHeight: (height: number) => void }) {
  const [result, setResult] = useState<{ url: string } | { error: string }>();
  const { previewId, title } = reference;
  useEffect(() => {
    const controller = new AbortController();
    void getHtmlPreviewUrl(chatId, previewId, toolCallId, controller.signal).then(
      (url) => {
        if (!controller.signal.aborted) setResult({ url });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setResult({
            error:
              error instanceof ApiRequestError && error.status === 404
                ? 'This preview is no longer available.'
                : "The preview couldn't be loaded.",
          });
        }
      },
    );
    return () => controller.abort();
  }, [chatId, previewId, toolCallId]);

  if (!result) return <BodyNote>Loading preview…</BodyNote>;
  if ('error' in result)
    return (
      <div data-testid={`${testId}-unavailable`}>
        <BodyNote>{result.error}</BodyNote>
      </div>
    );
  return (
    <HtmlPreviewFrame
      url={result.url}
      title={title ?? 'HTML preview'}
      testId={`${testId}-frame`}
      height={height}
      onHeight={onHeight}
    />
  );
}
