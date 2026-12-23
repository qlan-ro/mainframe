/**
 * A private draft the agent saved with `artifact_create`. The draft is read from
 * the call's own result and opened in the chat's own project, so a result can
 * only ever open a draft of the project the transcript belongs to. The phone
 * has no library, so there the draft opens to read, and the row says where to edit it.
 */
import { useState } from 'react';
import { FolderOpen } from 'lucide-react';
import { savedDraft } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-values';
import { ArtifactLibraryDialog } from '@/features/artifact-library/ArtifactLibraryDialog';
import { DraftReader } from '@/features/artifact-library/DraftReader';
import { useOwnChatState } from '../../runtime/own-chat-state';
import { ResultBlock } from '../../tools/bodies/ResultText';
import { BodyNote } from '../../tools/bodies/Surface';
import { isTouchTranscript } from '../../transcript-density';
import { RowAction, RowDisclosure, traceStatus } from './RowDisclosure';
import { RowGlyph } from './RowGlyph';
import { useStepDuration } from './StepClock';
import { receiptText, useToolFacts, type ToolRowProps } from './ToolRow';
import { useStepThinking } from './TurnProgress';
import { KIND_ICONS, STATUS_WORDS } from './tool-icons';
import { useFailedOpen } from './use-failed-open';

const SAVED = 'Saved privately in this project’s artifact library. Only you can publish it.';
const ELSEWHERE =
  'Saved privately in this project’s artifact library. Edit or publish it in Mainframe on your computer.';

export function ArtifactDraftRow({ unit, part, turnKey }: ToolRowProps) {
  const { thinking, ...thinkingProps } = useStepThinking(unit.key);
  const facts = useToolFacts({ unit, part });
  const { status } = facts;
  const projectId = useOwnChatState((state) => state.chatConfig?.projectId);
  const [open, setOpen] = useState(false);
  const failedOpen = useFailedOpen(turnKey, part.toolCallId, unit.key, unit.messageId);
  const duration = useStepDuration({ ...facts, running: status === 'running' });
  const draft = status === 'success' ? savedDraft(part) : null;
  const touch = isTouchTranscript();
  const openable = draft !== null && Boolean(projectId);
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
        actions={
          openable ? (
            <RowAction label="Open the draft" testId="artifact-draft-open" onClick={() => setOpen(true)}>
              <FolderOpen />
            </RowAction>
          ) : undefined
        }
        defaultOpen={failedOpen || (draft !== null && touch)}
        tool={part.toolName}
        output
        anchor={{ 'data-activity-id': part.toolCallId }}
      >
        {draft ? (
          <BodyNote>{touch ? ELSEWHERE : SAVED}</BodyNote>
        ) : status === 'failed' || status === 'success' || status === 'denied' ? (
          <ResultBlock part={part} failed={status === 'failed'} testId="artifact-draft-result" />
        ) : undefined}
      </RowDisclosure>
      {open &&
        projectId &&
        draft &&
        (touch ? (
          <DraftReader
            projectId={projectId}
            draftId={draft.artifactId}
            title={draft.title}
            close={() => setOpen(false)}
          />
        ) : (
          <ArtifactLibraryDialog projectId={projectId} draftId={draft.artifactId} close={() => setOpen(false)} />
        ))}
    </>
  );
}
