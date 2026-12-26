import { ConversationVisibility } from '../../runtime/conversation-visibility';
import { useContext } from 'react';
import { useUiPrefs, usesMountedTranscript } from '@/store/ui-prefs';
import { AgentSteps, type AgentStepsProps } from './AgentSteps';
import { abandonSubagentPage, historyKey, useSubagentHistoryStore } from './subagent-history-store';
import { BottomEdge, TopEdge } from './SubagentStepsEdges';
import { SubagentTranscriptScope, useTranscriptScope } from './transcript-scope';
import { useShownSteps, useStepsLoad, useStepsOpen, useStepsPaging } from './use-historical-steps';

export type HistoricalAgentStepsProps = AgentStepsProps & {
  chatId: string;
  nativeAgentId?: string | null;
  refreshOnOutcome?: boolean;
  liveResume?: boolean;
  /** The card's row draws its last steps live (todo #467): they stay through loading, failure and the settle refresh, on either list. */
  livePreview?: boolean;
  /** The Claude workflow run whose agent `nativeAgentId` is (R13): its transcript is in the run's directory. */
  workflowRunId?: string;
  /** Each new value reads the newest page again, keeping what is held: a live workflow agent's steps. */
  liveKey?: string;
};

export function HistoricalAgentSteps({
  chatId,
  nativeAgentId,
  refreshOnOutcome,
  liveResume,
  livePreview,
  workflowRunId,
  liveKey,
  ...props
}: HistoricalAgentStepsProps) {
  const plain = useUiPrefs(usesMountedTranscript);
  const mergeLive = livePreview === true || (plain && liveResume === true);
  const { toolCallId } = props;
  // A workflow agent's attempts each have their own steps: a retry at the same index is another agent.
  const key = historyKey(chatId, toolCallId, ...(workflowRunId ? [workflowRunId, nativeAgentId ?? ''] : []));
  const entry = useSubagentHistoryStore((state) => state.entries.get(key));
  // Where this call itself lives: the chat, or the sub-agent whose page holds the row.
  const { subagentId: callSource } = useTranscriptScope();
  const load = useStepsLoad({ chatId, key, mergeLive, nativeAgentId, toolCallId, workflowRunId });
  const outcome = refreshOnOutcome ? props.outcome : undefined;
  const visible = useContext(ConversationVisibility);
  useStepsOpen(load, { outcome, visible, mergeLive, liveKey });
  const { top, bottom, loadOlder, loadNewer } = useStepsPaging(key, entry, visible, load);
  const retry = () => {
    abandonSubagentPage(key);
    load(entry?.side ?? 'open');
  };
  const messages = useShownSteps(entry, props.messages, props.outcome, toolCallId, { livePreview, mergeLive });

  return (
    <>
      <TopEdge
        edgeRef={top}
        entry={entry}
        toolCallId={toolCallId}
        canRetry={nativeAgentId !== null}
        onRetry={retry}
        onOlder={loadOlder}
      />
      {/* Only rows read from the child's page live in its transcript. The steps an
          older parent kept inline, and the call's own result, live where the call does. */}
      <SubagentTranscriptScope subagentId={entry ? (nativeAgentId ?? toolCallId) : callSource}>
        <AgentSteps
          {...props}
          messages={messages}
          startsLate={Boolean(entry?.before)}
          endsEarly={entry?.later === true}
          after={
            <>
              <BottomEdge edgeRef={bottom} entry={entry} toolCallId={toolCallId} onRetry={retry} onNewer={loadNewer} />
              {props.after}
            </>
          }
          resultBody={
            props.resultBody && (
              <SubagentTranscriptScope subagentId={callSource}>{props.resultBody}</SubagentTranscriptScope>
            )
          }
        />
      </SubagentTranscriptScope>
    </>
  );
}
