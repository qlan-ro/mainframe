/**
 * A sub-agent tab's own tool call, fetched by itself (todo #460).
 *
 * A call below the parent transcript's history floor is read with
 * `_mainframe.dev/history_around` (`before: 0, after: 0, includeDescendants`): the call, its
 * ancestors and its steps (the items under it), held in this tab's state and never merged into the parent's
 * window, so neither opening nor restoring a tab pages the parent.
 *
 * A window is a snapshot: the connection's stream drops changes below its
 * floor. So while the call is held here, it is re-fetched on exactly the
 * events that can change it without the stream saying so:
 *   - the turn ends (a foreground agent has finished by then),
 *   - a compaction boundary arrives, or a resync/clear/reset reloads the transcript,
 *   - the daemon's task for this call changes (a background agent's progress
 *     and completion arrive on that side-band, not on the paged stream),
 *   - the tab is brought to the front.
 * Nothing polls. It is asked for only once the parent's first window has loaded and the call is
 * not in it; a call in the live window, context ancestors included, is the stream's, which keeps it
 * current. A context call has lost its steps above the floor, so those come from here.
 */
import { useEffect, useReducer, useRef, useState } from 'react';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { AcpItemAccumulator } from '@qlan-ro/mainframe-client-core/transcript/view-model/acp-item-accumulator';
import { TranscriptConverter } from '@/features/chat/view-model/convert-acp-item';
import { normalizeMessage } from '@/features/chat/view-model/aui-bridge';
import { sessionRuns } from './agent-status';
import {
  findSubagentCall,
  type SubagentCall,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/find-subagent-call';

export type OwnCall =
  | { kind: 'pending' }
  /** The daemon cannot answer `history_around`: the caller pages the parent as it always did. */
  | { kind: 'unsupported' }
  | { kind: 'missing' }
  | { kind: 'error'; message: string }
  | { kind: 'call'; call: SubagentCall; messages: readonly TranscriptMessage[]; omitted: boolean };

const PENDING: OwnCall = { kind: 'pending' };

/** Counts the events that leave a held snapshot behind. */
function useRefetchVersion(
  controller: AcpChatController,
  state: ChatThreadState,
  taskKey: string | null,
  active: boolean,
): [number, () => void] {
  const [version, bump] = useReducer((n: number) => n + 1, 0);
  const running = sessionRuns(state);
  const generation = controller.historyGeneration;
  const { compactionCount } = state;
  const seen = useRef({ running, compactionCount, generation, taskKey, active });
  useEffect(() => {
    const before = seen.current;
    seen.current = { running, compactionCount, generation, taskKey, active };
    const turnEnded = before.running && !running;
    const compacted = before.compactionCount !== compactionCount;
    const reloaded = before.generation !== generation;
    // The list arriving is not a change of the call; a task appearing or moving once it has is.
    const taskMoved = before.taskKey !== null && before.taskKey !== taskKey;
    const shown = !before.active && active;
    if (turnEnded || compacted || reloaded || taskMoved || shown) bump();
  }, [running, compactionCount, generation, taskKey, active]);
  return [version, bump];
}

export function useOwnSubagentCall(options: {
  controller: AcpChatController;
  state: ChatThreadState;
  toolCallId: string;
  /** False while nothing is missing: a saved nested call, the parent not loaded yet, or the live window holding the call whole. */
  enabled: boolean;
  /** The daemon's tasks for this call as one comparable string; null until the daemon has listed any. */
  taskKey: string | null;
  active: boolean;
}): { own: OwnCall; retry: () => void } {
  const { controller, state, toolCallId, enabled, taskKey, active } = options;
  const [held, setHeld] = useState<OwnCall>(PENDING);
  // Entering or leaving the window drops the copy: one kept past that is older than the live one.
  const [wasEnabled, setWasEnabled] = useState(enabled);
  if (wasEnabled !== enabled) {
    setWasEnabled(enabled);
    setHeld(PENDING);
  }
  const [version, refetch] = useRefetchVersion(controller, state, taskKey, active);

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    controller.subagentHistory.around(toolCallId).then(
      (result) => {
        if (cancelled) return;
        if (result === null) return setHeld({ kind: 'unsupported' });
        const accumulator = new AcpItemAccumulator();
        accumulator.prepend(result.updates ?? []);
        const messages = new TranscriptConverter()
          .convert(accumulator.itemsInOrder, () => new Date(0))
          .map(normalizeMessage);
        const call = result.stale ? null : findSubagentCall(messages, toolCallId);
        setHeld(
          call ? { kind: 'call', call, messages, omitted: result.hasMoreDescendants === true } : { kind: 'missing' },
        );
      },
      (cause: unknown) => {
        if (cancelled) return;
        // A failed refresh keeps the call already shown.
        setHeld((current) =>
          current.kind === 'call'
            ? current
            : { kind: 'error', message: cause instanceof Error ? cause.message : 'The worker didn’t answer' },
        );
      },
    );
    return () => {
      cancelled = true;
    };
  }, [controller, toolCallId, enabled, version]);

  const retry = () => {
    setHeld((current) => (current.kind === 'call' ? current : PENDING));
    refetch();
  };
  return { own: enabled ? held : PENDING, retry };
}
