/**
 * How a saved sub-agent's steps load and what they show.
 *
 * `useStepsOpen`: when the steps read their newest page: once on open, again when its card
 * ends (`outcome`), and, for a followed workflow agent (`liveKey`), on every reopen and every
 * new key. A live merge or a followed agent reads nothing while its conversation is hidden;
 * it catches up when it shows.
 */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { useKnownDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { subagentPromptId } from '@qlan-ro/mainframe-client-core/transcript/view-model/subagent-facts';
import type { AgentOutcome } from './agent-outcome';
import { mergeLivePreview, mergeResumedRecords, stepsBySource } from './merge-resumed-records';
import { loadSubagentPage, type LoadSide, type SubagentHistoryEntry } from './subagent-history-store';
import { useStreamedSteps } from './use-streamed-steps';
import { useAnnounceSubagentPages, useEdgePaging } from './use-subagent-paging';

type Load = (side?: LoadSide, refresh?: boolean, preserve?: boolean) => void;

export function useStepsOpen(
  load: Load,
  {
    outcome,
    visible,
    mergeLive,
    liveKey,
  }: {
    outcome: AgentOutcome | undefined;
    visible: boolean;
    mergeLive: boolean;
    liveKey: string | undefined;
  },
) {
  const follows = liveKey !== undefined;
  const loaded = useRef<{ load: Load; outcome: typeof outcome } | undefined>(undefined);
  const followed = useRef(liveKey);
  useEffect(() => {
    if ((mergeLive || follows) && !visible) {
      if (outcome === 'going') loaded.current = undefined;
      return;
    }
    if (loaded.current?.load === load && loaded.current.outcome === outcome) return;
    loaded.current = { load, outcome };
    followed.current = liveKey;
    // Steps cached before a followed tab closed may be stale: its first read refreshes them.
    load('open', follows || (outcome !== undefined && outcome !== 'going'), follows || mergeLive);
  }, [follows, liveKey, load, mergeLive, outcome, visible]);
  useEffect(() => {
    if (!visible || followed.current === liveKey) return;
    followed.current = liveKey;
    load('open', true, true);
  }, [liveKey, load, visible]);
}

/** Reads one page of the agent's history into the store under `key`: its run's transcript for a workflow agent. */
export function useStepsLoad({
  chatId,
  key,
  mergeLive,
  nativeAgentId,
  toolCallId,
  workflowRunId,
}: {
  chatId: string;
  key: string;
  mergeLive: boolean;
  nativeAgentId: string | null | undefined;
  toolCallId: string;
  workflowRunId: string | undefined;
}): Load {
  const port = useKnownDaemonPort();
  return useCallback(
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
}

/** The steps to draw: the saved pages, merged with the row's own live steps where it has them. */
export function useShownSteps(
  entry: SubagentHistoryEntry | undefined,
  own: readonly TranscriptMessage[],
  outcome: AgentOutcome | undefined,
  toolCallId: string,
  { livePreview, mergeLive }: { livePreview: boolean | undefined; mergeLive: boolean },
): readonly TranscriptMessage[] {
  const saved = entry?.messages;
  const live = useMemo(() => (livePreview ? stepsBySource(own) : own), [livePreview, own]);
  const streamed = useStreamedSteps(livePreview === true, live, subagentPromptId(toolCallId), saved);
  // Pages a refresh read after the card ended are authoritative for the parts they hold.
  const settled = outcome !== 'going' && entry?.settled === true;
  return useMemo(() => {
    // Until a page lands the row's own steps are all there is: loading or a failed load never blanks them.
    if (streamed) return saved?.length ? mergeLivePreview(saved, streamed, settled) : own;
    return mergeLive ? mergeResumedRecords(saved, own) : (saved ?? own);
  }, [saved, mergeLive, own, streamed, settled]);
}

/** The edges above and below the steps page in as the reader reaches them, while the steps show and none load. */
export function useStepsPaging(key: string, entry: SubagentHistoryEntry | undefined, visible: boolean, load: Load) {
  const top = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const loadOlder = useCallback(() => load('older'), [load]);
  const loadNewer = useCallback(() => load('newer'), [load]);
  const idle = entry !== undefined && !entry.loading && !entry.error;
  useEdgePaging(top, 'older', visible && idle && Boolean(entry?.before), loadOlder);
  useEdgePaging(bottom, 'newer', visible && idle && entry?.later === true, loadNewer);
  useAnnounceSubagentPages(key);
  return { top, bottom, loadOlder, loadNewer };
}
