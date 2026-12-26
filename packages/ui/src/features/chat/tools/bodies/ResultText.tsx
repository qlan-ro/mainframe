/** A call's result as text: one the daemon cut short offers the whole of it. */
import { OutputLocations } from './OutputLocations';
import type { ReactNode } from 'react';
import { printedText, resolveResultText } from '../shared';
import { useChatId } from '../chat-tool-context';
import { useTranscriptScope } from '../../messages/turn/transcript-scope';
import { ToolResultExpand } from '../ToolResultExpand';
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { KeyValue, Surface } from './Surface';

/** The text alone, where a surface already holds it. */
export function ResultText({
  part,
  renderPreview,
  lead,
}: {
  part: ToolPart;
  renderPreview?: (content: string) => ReactNode;
  lead?: ReactNode;
}) {
  const chatId = useChatId();
  const { subagentId } = useTranscriptScope();
  const { text, truncated, fullBytes } = resolveResultText(part.result, printedText);
  if (truncated && chatId)
    return (
      <ToolResultExpand
        chatId={chatId}
        toolUseId={part.toolCallId}
        agentId={subagentId}
        truncatedContent={text}
        fullBytes={fullBytes}
        renderPreview={renderPreview}
        lead={lead}
      />
    );
  return renderPreview ? (
    renderPreview(text)
  ) : (
    <pre className="whitespace-pre">
      <OutputLocations text={text} />
    </pre>
  );
}

export function ResultBlock({
  part,
  failed,
  testId,
  renderPreview,
}: {
  part: ToolPart;
  failed: boolean;
  testId: string;
  renderPreview?: (content: string) => ReactNode;
}) {
  return (
    <Surface className="max-h-96 overflow-y-auto">
      <KeyValue
        label={failed ? 'Error' : 'Result'}
        hideLabel={renderPreview != null}
        tone={failed ? 'fail' : undefined}
        testId={testId}
      >
        <ResultText part={part} renderPreview={renderPreview} />
      </KeyValue>
    </Surface>
  );
}
