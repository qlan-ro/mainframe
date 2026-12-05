/**
 * A page the agent published with `html_render` (todo #437). The reference
 * is read from the call's own result, never from text the model wrote, and
 * the page is resolved through the chat and the call that published it, so
 * a reference shown on another row resolves to nothing. A result that
 * carries no reference keeps the ordinary result text.
 */
import type { HtmlPreviewRef } from '@qlan-ro/mainframe-types';
import { useChatId } from '../../tools/chat-tool-context';
import { BodyNote } from '../../tools/bodies/Surface';
import { ResultBlock } from '../../tools/bodies/ResultText';
import { HtmlPreviewBody } from '../../tools/html-preview/HtmlPreviewBody';
import { inlinePreviewReference } from './inline-preview-reference';
import { publishedPreview } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-values';
import { RowDisclosure, traceStatus } from './RowDisclosure';
import { useStepThinking } from './TurnProgress';
import { RowGlyph } from './RowGlyph';
import { useStepDuration } from './StepClock';
import { receiptText, useToolFacts, type ToolRowProps } from './ToolRow';
import { KIND_ICONS, STATUS_WORDS } from './tool-icons';
import { useFailedOpen } from './use-failed-open';

function size(bytes: number): string {
  return bytes >= 1024 ? `${Math.round(bytes / 1024)} KB` : `${bytes} B`;
}

export function HtmlPreviewRow({ wrapFallback, ...props }: ToolRowProps) {
  const { part } = props;
  const facts = useToolFacts(props);
  const chatId = useChatId();
  const inline = inlinePreviewReference(part, facts.status);
  if (inline) {
    return (
      <HtmlPreviewBody
        chatId={chatId}
        toolCallId={part.toolCallId}
        reference={inline}
        testId={`html-preview-${part.toolCallId}`}
      />
    );
  }
  const fallback = (
    <HtmlPreviewFallback
      {...props}
      facts={facts}
      reference={facts.status === 'success' ? publishedPreview(part) : null}
    />
  );
  return wrapFallback ? wrapFallback(fallback) : fallback;
}

function HtmlPreviewFallback({
  unit,
  part,
  turnKey,
  facts,
  reference,
}: ToolRowProps & { facts: ReturnType<typeof useToolFacts>; reference: HtmlPreviewRef | null }) {
  const { thinking, ...thinkingProps } = useStepThinking(unit.key);
  const { status } = facts;
  const failed = status === 'failed';
  const failedOpen = useFailedOpen(turnKey, part.toolCallId, unit.key, unit.messageId);
  const duration = useStepDuration({ ...facts, running: status === 'running' });
  const title = reference?.title ?? 'HTML preview';
  const testId = `chat-row-${part.toolCallId}`;
  return (
    <RowDisclosure
      rowKey={unit.key}
      testId={testId}
      name={thinking ? 'Thinking' : `${facts.verb} ${title}`}
      {...thinkingProps}
      statusWord={STATUS_WORDS[status]}
      icon={<RowGlyph icon={KIND_ICONS['html-preview']} status={status} />}
      verb={facts.verb}
      target={title}
      receipt={receiptText(reference ? size(reference.bytes) : facts.receipt, duration)}
      status={traceStatus(status)}
      output
      defaultOpen={failedOpen || reference !== null}
      tool={part.toolName}
      anchor={{ 'data-activity-id': part.toolCallId }}
    >
      {reference ? (
        <BodyNote>Interactive previews aren’t available here.</BodyNote>
      ) : failed || status === 'success' || status === 'denied' ? (
        <ResultBlock part={part} failed={failed} testId="html-preview-result" />
      ) : undefined}
    </RowDisclosure>
  );
}
