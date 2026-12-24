/** A private draft the agent saved with `artifact_create`, read from the call's own result. A press opens it. */
import { AppWindow } from 'lucide-react';
import { savedDraft } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-values';
import { ResultBlock } from '../../tools/bodies/ResultText';
import { RowDisclosure, traceStatus } from './RowDisclosure';
import { RowGlyph } from './RowGlyph';
import { useOpenDraft } from './SavedDrafts';
import { useStepDuration } from './StepClock';
import { receiptText, useToolFacts, type ToolRowProps } from './ToolRow';
import { useStepThinking } from './TurnProgress';
import { KIND_ICONS, STATUS_WORDS } from './tool-icons';
import { useFailedOpen } from './use-failed-open';

export function ArtifactDraftRow({ unit, part, turnKey }: ToolRowProps) {
  const { thinking, ...thinkingProps } = useStepThinking(unit.key);
  const facts = useToolFacts({ unit, part });
  const { status } = facts;
  const failedOpen = useFailedOpen(turnKey, part.toolCallId, unit.key, unit.messageId);
  const duration = useStepDuration({ ...facts, running: status === 'running' });
  const draft = status === 'success' ? savedDraft(part) : null;
  const { press, opened } = useOpenDraft(
    draft && { id: draft.artifactId, title: draft.title },
    `artifact-draft-open-${part.toolCallId}`,
  );
  return (
    <>
      <RowDisclosure
        rowKey={unit.key}
        testId={`chat-row-${part.toolCallId}`}
        name={thinking ? 'Thinking' : `${facts.verb} ${draft?.title ?? facts.target}`}
        {...thinkingProps}
        statusWord={STATUS_WORDS[status]}
        icon={<RowGlyph icon={KIND_ICONS['artifact-draft']} status={status} />}
        verb={facts.verb}
        target={draft?.title ?? facts.target}
        receipt={receiptText(facts.receipt, duration)}
        status={traceStatus(status)}
        press={press}
        trailing={press && <AppWindow />}
        defaultOpen={failedOpen}
        tool={part.toolName}
        output
        anchor={{ 'data-activity-id': part.toolCallId }}
      >
        {!draft && (status === 'failed' || status === 'success' || status === 'denied') ? (
          <ResultBlock part={part} failed={status === 'failed'} testId="artifact-draft-result" />
        ) : undefined}
      </RowDisclosure>
      {opened}
    </>
  );
}
