import { useContext } from 'react';
import { OpenAgentPage } from '../../agent-pages';
import { AgentDetail, AgentLine } from './AgentLine';
import { AgentPreview, latestStep } from './AgentPreview';
/** A sub-agent: its name, what it was asked, its steps as rows, and what it answered (T1c). */
import { Button } from '@/components/ui/button';
import { useRetainedValue } from '@/components/ui/disclosure-state';
import {
  hasEarlierSteps,
  resumedAgentId,
  stepsFromHistory,
  subagentFact,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/subagent-facts';
import { resumeIndex } from '@qlan-ro/mainframe-client-core/transcript/view-model/subagent-resume-index';
import { PanelRight } from 'lucide-react';
import { openSubagentTab } from '@/features/workspace-chat/conversation-tabs';
import { agentLaunched, argText } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-values';
import { useThreadMessagesSelector } from '../../view-model/message-data';
import { rowName } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-row';
import { resolveResultText } from '../../tools/shared';
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { ResultText } from '../../tools/bodies/ResultText';
import { BodyNote } from '../../tools/bodies/Surface';
import { HistoricalAgentSteps } from './HistoricalAgentSteps';
import { useBatchedWords } from './AgentBatch';
import { AgentSteps } from './AgentSteps';
import { useAgentStop, useAgentWork } from './agent-world';
import { RowAction, RowDisclosure, traceStatus } from './RowDisclosure';
import { RowGlyph } from './RowGlyph';
import { StopAction } from './StopAction';
import { useStepDuration } from './StepClock';
import { receiptText, useToolFacts, type ToolRowProps } from './ToolRow';
import { KIND_ICONS, STATUS_WORDS, type RowStatus } from './tool-icons';
import { useTranscriptScope } from './transcript-scope';
import { useFailedOpen } from './use-failed-open';
import { historyKey, useSubagentHistoryStore } from './subagent-history-store';

/** What the call's own receipt can't say: it may have returned before the work ended. */
const WORDS: Partial<Record<RowStatus, string>> = {
  'needs-you': 'waiting on you',
  running: 'running',
  stopped: 'stopped',
  failed: 'failed',
};

const shortCount = (n: number) => (n < 1000 ? `${n}` : `${Math.round(n / 1000)}k`);

/** Whether the agent's own transcript says anything. */
const answered = (part: ToolPart): boolean =>
  (part.messages ?? []).some(
    (message) =>
      message.role === 'assistant' && message.content.some((entry) => entry.type === 'text' && entry.text.trim()),
  );

function AgentModel({ model }: { model: string }) {
  return (
    <BodyNote testId="chat-agent-model">
      Model <span className="mf-tr-mono text-foreground">{model}</span>
    </BodyNote>
  );
}

export function AgentRow({ unit, part, turnKey }: ToolRowProps) {
  const facts = useToolFacts({ unit, part });
  const { text, truncated } = resolveResultText(part.result);
  const resumed = resumedAgentId(part.result);
  const launched = agentLaunched(text);
  const prompt = resumed
    ? argText(part, 'message') || argText(part, 'content') || argText(part, 'prompt')
    : argText(part, 'prompt');
  const { status, outcome, standing } = useAgentWork(part);
  const replay = subagentFact(part);
  const historical = outcome === 'going' ? undefined : replay;
  const nativeAgentId = replay?.nativeAgentId;
  const hasVisibleResume = useThreadMessagesSelector(
    (messages) => !resumed && !replay?.hasResume && Boolean(nativeAgentId && resumeIndex(messages).has(nativeAgentId)),
  );
  const hasResume = replay?.hasResume || hasVisibleResume;
  const resultRound = resumed ? 'resume' : hasResume ? 'initial' : undefined;
  const summary = resultRound && historical?.source === 'tail' ? undefined : historical?.summary;
  const own = status === facts.status;
  const duration = useStepDuration({
    ...facts,
    ...(historical?.durationMs == null ? {} : { timing: undefined, reportedDurationMs: historical.durationMs }),
    running: status === 'running' && own,
  });
  const { chatId, ancestors } = useTranscriptScope();
  const historyStatus = useSubagentHistoryStore((store) => {
    if (!chatId || historical?.status !== 'unknown') return false;
    const entry = store.entries.get(historyKey(chatId, part.toolCallId));
    return entry?.error ? 'Couldn’t load the steps' : entry && !entry.loading ? 'Status unavailable' : false;
  });
  const failed = useFailedOpen(turnKey, part.toolCallId, unit.key, unit.messageId);
  const title = historical?.title || facts.target || facts.verb;
  const model = argText(part, 'model');
  const word =
    standing?.label ??
    (historical && status !== 'running'
      ? (
          {
            ...WORDS,
            unknown: historyStatus || 'Open to see status',
            success: 'completed',
          } as Partial<Record<RowStatus, string>>
        )[status]
      : own && status !== 'running'
        ? facts.receipt
        : WORDS[status]);
  const { onStop, stopping } = useAgentStop(part.toolCallId, title);
  const openPage = useContext(OpenAgentPage);
  const open = () =>
    (openPage ?? openSubagentTab)({
      chatId: chatId!,
      toolCallId: part.toolCallId,
      messageId: unit.messageId,
      savedNestedCall:
        historical && ancestors.length
          ? {
              type: 'tool-call',
              toolCallId: part.toolCallId,
              toolName: part.toolName,
              args: part.args,
              argsText: part.argsText,
              result: part.result,
              isError: part.isError,
              providerMetadata: { mainframe: { subagentFact: historical } },
            }
          : undefined,
      title: historical?.title || argText(part, 'description') || facts.verb,
    });
  // The row holds the card's last steps (todo #467); the rest load from its history on request.
  const [allSteps, setAllSteps] = useRetainedValue(`all-steps:${unit.key}`, false);
  const earlier = hasEarlierSteps(part);
  const fromHistory = stepsFromHistory(part, Boolean(historical) && status !== 'running');
  const Steps = chatId && (fromHistory || (earlier && allSteps)) ? HistoricalAgentSteps : AgentSteps;
  const earlierButton = chatId && earlier && Steps === AgentSteps && (
    <Button
      data-testid={`chat-agent-earlier-steps-${part.toolCallId}`}
      variant="ghost"
      onClick={() => setAllSteps(true)}
    >
      Earlier steps
    </Button>
  );
  const counts = receiptText(
    historical?.toolUseCount == null ? undefined : `${historical.toolUseCount} tools`,
    historical?.tokens == null ? undefined : `${shortCount(historical.tokens)} tokens`,
  );
  const words = useBatchedWords({ verb: facts.verb, target: historical?.title || facts.target }, facts.verb);
  const preview = latestStep(part.messages ?? []);
  const said = summary || (outcome === 'going' || launched || resumed ? preview : text || preview);
  if (openPage && chatId)
    return (
      <AgentLine
        testId={`chat-row-${part.toolCallId}`}
        name={title}
        icon={!words.listed && <RowGlyph icon={KIND_ICONS.subagent} status={status} />}
        status={status}
        duration={duration}
        detail={said && <AgentDetail text={said} />}
        tool={part.toolName}
        toolCallId={part.toolCallId}
        onOpen={open}
      />
    );
  return (
    <>
      <RowDisclosure
        rowKey={unit.key}
        testId={`chat-row-${part.toolCallId}`}
        name={rowName(facts)}
        statusWord={STATUS_WORDS[status]}
        icon={<RowGlyph icon={KIND_ICONS.subagent} status={status} />}
        {...words}
        strong={!words.listed}
        receipt={receiptText(word, duration)}
        status={traceStatus(status)}
        actions={
          chatId && (
            <>
              {onStop && (
                <StopAction
                  title={title}
                  testId={`chat-task-stop-${part.toolCallId}`}
                  stopping={stopping}
                  onStop={onStop}
                />
              )}
              <RowAction
                label={`Open ${title} in the workspace`}
                hoverOnly
                desktopOnly
                testId={`chat-task-open-${part.toolCallId}`}
                onClick={open}
              >
                <PanelRight />
              </RowAction>
            </>
          )
        }
        defaultOpen={failed && !words.listed}
        tool={part.toolName}
        anchor={{ 'data-activity-id': part.toolCallId }}
      >
        <Steps
          chatId={chatId ?? ''}
          messages={part.messages ?? []}
          before={
            (model || earlierButton) && (
              <>
                {model && <AgentModel model={model} />}
                {earlierButton}
              </>
            )
          }
          messageId={unit.messageId}
          toolCallId={part.toolCallId}
          prompt={prompt}
          counts={counts}
          {...(Steps === HistoricalAgentSteps
            ? {
                nativeAgentId: resumed ?? historical?.nativeAgentId,
                refreshOnOutcome: Boolean(resumed) || earlier,
                liveResume: Boolean(resumed),
                livePreview: earlier && !resumed,
              }
            : {})}
          outcome={outcome}
          resultRound={resultRound}
          result={summary ?? (launched || resumed ? '' : text)}
          resultBody={!resumed && truncated && <ResultText part={part} />}
          // Started and never heard of again: all there is to say.
          after={
            !historical?.summary && launched && status !== 'running' && !answered(part) && <BodyNote>{text}</BodyNote>
          }
        />
      </RowDisclosure>
      {!words.listed && <AgentPreview rowKey={unit.key} failed={failed} status={status} text={said} />}
    </>
  );
}
