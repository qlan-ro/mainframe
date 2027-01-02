import { StateRow } from '@/features/shared/StateRow';
import { useContext, useEffect, useRef, useState } from 'react';
import type { HtmlPreviewRef } from '@qlan-ro/mainframe-types';
import { getHtmlPreviewUrl } from '@/lib/api/html-previews';
import { ApiRequestError } from '@/lib/api/http';
import { ConversationVisibility } from '../../runtime/conversation-visibility';
import { isTouchTranscript } from '../../transcript-density';
import { BodyNote } from '../bodies/Surface';
import { HtmlPreviewFrame } from './HtmlPreviewFrame';
import { PreviewMenu } from './PreviewMenu';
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
  if (!active) return null;
  return <VisiblePreview key={JSON.stringify([chatId, toolCallId, reference.previewId])} {...props} chatId={chatId} />;
}

function VisiblePreview(props: BodyProps & { chatId: string }) {
  const slot = useRef<HTMLDivElement>(null);
  const visible = usePreviewVisibility(slot);
  const [height, setHeight] = useState(320);
  return (
    <div
      ref={slot}
      style={{ minHeight: height }}
      data-activity-id={props.toolCallId}
      data-testid={`${props.testId}-slot`}
    >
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
  const [result, setResult] = useState<{ url: string } | { error: string; retryable: boolean }>();
  const [attempt, setAttempt] = useState(0);
  const { previewId, title } = reference;
  const retry = () => {
    setResult(undefined);
    setAttempt((previous) => previous + 1);
  };
  useEffect(() => {
    const controller = new AbortController();
    void getHtmlPreviewUrl(chatId, previewId, toolCallId, controller.signal).then(
      (url) => {
        if (!controller.signal.aborted) setResult({ url });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setResult({
            retryable: !(error instanceof ApiRequestError && error.status === 404),
            error:
              error instanceof ApiRequestError && error.status === 404
                ? 'This preview is no longer available.'
                : 'The worker didn’t send it',
          });
        }
      },
    );
    return () => controller.abort();
  }, [attempt, chatId, previewId, toolCallId]);

  if (!result)
    return <div role="status" aria-label="Loading preview" className="rounded-lg bg-muted" style={{ height }} />;
  if ('error' in result)
    return (
      <div data-testid={`${testId}-unavailable`}>
        {result.retryable ? (
          <StateRow
            state="failed"
            message="Couldn’t show the preview"
            reason={result.error}
            onRetry={retry}
            testId={`${testId}-retry`}
          />
        ) : (
          <BodyNote>{result.error}</BodyNote>
        )}
      </div>
    );
  return (
    <div className="group/page relative" style={{ minHeight: height }}>
      <HtmlPreviewFrame
        url={result.url}
        title={title ?? 'HTML preview'}
        testId={`${testId}-frame`}
        height={height}
        onHeight={onHeight}
        onRetry={retry}
      />
      {/* The phone has no Downloads folder to save to. */}
      {!isTouchTranscript() && (
        <PreviewMenu chatId={chatId} toolCallId={toolCallId} reference={reference} testId={testId} />
      )}
    </div>
  );
}
