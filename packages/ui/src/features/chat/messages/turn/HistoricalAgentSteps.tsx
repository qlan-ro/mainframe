import { ConversationVisibility } from '../../runtime/conversation-visibility';
import { useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { useUiPrefs } from '@/store/ui-prefs';
import { mergeLivePreview, mergeResumedRecords } from './merge-resumed-records';
import { subagentPromptId } from '../../view-model/subagent-facts';
import { Button } from '@/components/ui/button';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { useKnownDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { AgentSteps, type AgentStepsProps } from './AgentSteps';
import { useStreamedSteps } from './use-streamed-steps';
import { historyKey, loadSubagentPage, useSubagentHistoryStore, type LoadSide } from './subagent-history-store';
import { SubagentTranscriptScope, useTranscriptScope } from './transcript-scope';
import { useAnnounceSubagentPages, useEdgePaging } from './use-subagent-paging';

/**
 * The loading line is as tall as the button it replaces (`h-8`, the small ghost button), so pressing
 * "Earlier messages" or "Later messages" does not move the steps under the reader: the browser does
 * not anchor a change inside the block it anchors on.
 */
function Loading() {
  return (
    <span role="status" className="flex h-8 items-center">
      Loading sub-agent history…
    </span>
  );
}

export function HistoricalAgentSteps({
  chatId,
  nativeAgentId,
  refreshOnOutcome,
  liveResume,
  livePreview,
  workflowRunId,
  liveKey,
  ...props
}: AgentStepsProps & {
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
}) {
  const plain = useUiPrefs((state) => state.plainTranscript);
  const mergeLive = livePreview === true || (plain && liveResume === true);
  const port = useKnownDaemonPort();
  const { toolCallId } = props;
  const key = historyKey(chatId, toolCallId);
  const entry = useSubagentHistoryStore((state) => state.entries.get(key));
  // Where this call itself lives: the chat, or the sub-agent whose page holds the row.
  const { subagentId: callSource } = useTranscriptScope();
  const top = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);

  const load = useCallback(
    (side: LoadSide = 'open', refresh = false, preserve = mergeLive) => {
      if (port === null || nativeAgentId === null) return;
      const controller = chatControllerRegistry.getOrCreate(chatId, port);
      const agentId = nativeAgentId ?? toolCallId;
      void loadSubagentPage(
        key,
        (before, until) =>
          workflowRunId
            ? controller.subagentHistory.page(agentId, before, until, workflowRunId)
            : until
              ? controller.subagentHistory.page(agentId, before, until)
              : controller.subagentHistory.page(agentId, before),
        side,
        refresh,
        preserve,
      );
    },
    [chatId, key, mergeLive, nativeAgentId, port, toolCallId, workflowRunId],
  );
  const loadOlder = useCallback(() => load('older'), [load]);
  const loadNewer = useCallback(() => load('newer'), [load]);

  const outcome = refreshOnOutcome ? props.outcome : undefined;
  const visible = useContext(ConversationVisibility);
  const loaded = useRef<{ load: typeof load; outcome: typeof outcome } | undefined>(undefined);
  useEffect(() => {
    if (mergeLive && !visible) {
      if (outcome === 'going') loaded.current = undefined;
      return;
    }
    if (loaded.current?.load === load && loaded.current.outcome === outcome) return;
    loaded.current = { load, outcome };
    load('open', outcome !== undefined && outcome !== 'going');
  }, [load, mergeLive, outcome, visible]);
  const followed = useRef(liveKey);
  useEffect(() => {
    if (followed.current === liveKey) return;
    followed.current = liveKey;
    load('open', true, true);
  }, [liveKey, load]);
  const idle = entry !== undefined && !entry.loading && !entry.error;
  useEdgePaging(top, 'older', visible && idle && Boolean(entry?.before), loadOlder);
  useEdgePaging(bottom, 'newer', visible && idle && entry?.later === true, loadNewer);
  useAnnounceSubagentPages(key);
  const saved = entry?.messages;
  const streamed = useStreamedSteps(livePreview === true, props.messages, subagentPromptId(toolCallId), saved);
  // Pages a refresh read after the card ended are authoritative for the parts they hold.
  const settled = props.outcome !== 'going' && entry?.settled === true;
  const messages = useMemo(() => {
    // Until a page lands the row's own steps are all there is: loading or a failed load never blanks them.
    if (streamed) return saved?.length ? mergeLivePreview(saved, streamed, settled) : props.messages;
    return mergeLive ? mergeResumedRecords(saved, props.messages) : (saved ?? props.messages);
  }, [saved, mergeLive, props.messages, streamed, settled]);
  const loadingNewer = entry?.loading === true && entry.side === 'newer';

  return (
    <>
      <div ref={top} className="text-xs text-muted-foreground">
        {entry?.loading && !loadingNewer && <Loading />}
        {(!entry || entry.error) && (
          <div role="alert">
            Could not load sub-agent history.
            {nativeAgentId !== null && (
              <Button
                data-testid={`chat-agent-history-retry-${toolCallId}`}
                variant="ghost"
                size="sm"
                onClick={() => load(entry?.side ?? 'open')}
              >
                Retry
              </Button>
            )}
          </div>
        )}
        {idle && entry?.before && (
          <Button data-testid={`chat-agent-earlier-${toolCallId}`} variant="ghost" size="sm" onClick={loadOlder}>
            Earlier messages
          </Button>
        )}
      </div>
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
              {/* The newest pages were dropped while the reader paged up: they load again from here. */}
              <div ref={bottom} className="text-xs text-muted-foreground">
                {loadingNewer && <Loading />}
                {idle && entry?.later && (
                  <Button data-testid={`chat-agent-later-${toolCallId}`} variant="ghost" size="sm" onClick={loadNewer}>
                    Later messages
                  </Button>
                )}
              </div>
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
