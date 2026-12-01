/**
 * A page the agent published with `html_render` (todo #437). The reference
 * is read from the call's own result, never from text the model wrote, and
 * the page is resolved through the chat and the call that published it, so
 * a reference shown on another row resolves to nothing. A result that
 * carries no reference keeps the ordinary result text.
 */
import { useMemo } from 'react';
import { useChatId } from '../../tools/chat-tool-context';
import { ResultBlock } from '../../tools/bodies/ResultText';
import { HtmlPreviewBody } from '../../tools/html-preview/HtmlPreviewBody';
import { publishedPreview } from '../../view-model/turn/tool-values';
import { RowDisclosure } from './RowDisclosure';
import { RowGlyph } from './RowGlyph';
import { useStepDuration } from './StepClock';
import { receiptText, useToolFacts, type ToolRowProps } from './ToolRow';
import { KIND_ICONS, STATUS_WORDS } from './tool-icons';
import { useFailedOpen } from './use-failed-open';

function size(bytes: number): string {
  return bytes >= 1024 ? `${Math.round(bytes / 1024)} KB` : `${bytes} B`;
}

export function HtmlPreviewRow({ unit, part, turnKey }: ToolRowProps) {
  const facts = useToolFacts({ unit, part });
  const { status } = facts;
  const chatId = useChatId();
  const failed = status === 'failed';
  const reference = useMemo(() => (status === 'success' ? publishedPreview(part) : null), [status, part]);
  const failedOpen = useFailedOpen(turnKey, part.toolCallId, unit.key, unit.messageId);
  const duration = useStepDuration({ ...facts, running: status === 'running' });
  const title = reference?.title ?? 'HTML preview';
  const testId = `chat-row-${part.toolCallId}`;
  return (
    <RowDisclosure
      rowKey={unit.key}
      testId={testId}
      name={`${facts.verb} ${title}`}
      statusWord={STATUS_WORDS[status]}
      icon={<RowGlyph icon={KIND_ICONS['html-preview']} status={status} />}
      verb={facts.verb}
      target={title}
      receipt={receiptText(reference ? size(reference.bytes) : facts.receipt, duration)}
      tone={failed ? 'fail' : undefined}
      // An explicit publish is meant to be seen: the row opens on its run control.
      defaultOpen={failedOpen || reference !== null}
      tool={part.toolName}
      anchor={{ 'data-activity-id': part.toolCallId }}
    >
      {reference ? (
        <HtmlPreviewBody
          chatId={chatId}
          toolCallId={part.toolCallId}
          reference={reference}
          testId={`html-preview-${part.toolCallId}`}
        />
      ) : failed || status === 'success' ? (
        <ResultBlock part={part} failed={failed} testId="html-preview-result" />
      ) : undefined}
    </RowDisclosure>
  );
}
