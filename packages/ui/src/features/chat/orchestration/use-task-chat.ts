/**
 * A task chat's live transcript, for its parent's `delegate_task` card — read
 * through the same per-chat controller the child's own thread uses (`chatControllerRegistry`), so opening the child afterwards finds it
 * warm. Its requests show above the parent's composer (`gates/use-gate-queue`).
 *
 * Mounted only while the card is expanded, or closed over a task that runs (`useTaskStep`): the hook holds the controller's
 * facade activation (`holdActive`), which attaches the
 * child's session on the shared per-adapter `/acp/{profile}` connection — a
 * `session/resume` on a socket the app already has, not a new one — and
 * releases it on collapse or unmount, which detaches the stream again. The
 * side-band subscription goes with it: the rows of the task's own sub-agents
 * read its background tasks.
 */
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { useChatController } from '@/features/sessions/runtime/use-chat-controller';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { pendingCalls, sessionRuns } from '@/features/workspace-chat/agent-status';
import type { ChatThreadState, LoadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { AgentWorld } from '../messages/turn/agent-world';
import { chatTurns, overCalls } from '../messages/turn/chat-turns';
import { useAgentWorld } from '../messages/turn/use-live-children';
import { useControllerState } from '../runtime/use-chat-thread-runtime';
import { useNativeThreadMessages } from '../runtime/use-native-thread-messages';
import { TurnCache } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/turn-cache';
import { latestStep } from '../messages/turn/AgentPreview';
import { normalizeMessage } from '../view-model/aui-bridge';
import { latestMessages } from './task-chat-window';

export interface TaskChatView {
  messages: readonly TranscriptMessage[];
  hiddenCount: number;
  hasEarlier?: boolean;
  loadEarlier?: () => Promise<boolean>;
  loadState: LoadState;
  retry: () => Promise<void>;
  /** The calls of the child's that wait on a request. */
  pendingToolIds: ReadonlySet<string>;
  state: ChatThreadState;
  /** What the child's chat knows of its sub-agents. */
  world: AgentWorld;
}

/** The task's controller, attached to its stream while the caller is mounted. */
function useAttachedTask(chatId: string) {
  const controller = useChatController(chatId, useDaemonPort());
  // The hold also loads a cold controller (ChatActivation.ensureFacadeActive).
  useEffect(() => {
    const stop = controller.subscribeLive();
    const release = controller.holdActive();
    return () => {
      release();
      stop();
    };
  }, [controller]);
  return controller;
}

/** Looks back from the newest message, and converts only what it reads. */
function newestStep(messages: ChatThreadState['messages']): string | undefined {
  for (let at = messages.length - 1; at >= 0; at--) {
    const message = messages[at]!;
    const step = message.role === 'assistant' ? latestStep([normalizeMessage(message)]) : undefined;
    if (step) return step;
  }
  return undefined;
}

/** What a running task does now, for its closed row, which draws again only when that changes. */
export function useTaskStep(chatId: string): string | undefined {
  const controller = useAttachedTask(chatId);
  const subscribe = useCallback((listener: () => void) => controller.subscribeState(listener), [controller]);
  const read = useMemo(() => {
    let messages: ChatThreadState['messages'] | undefined;
    let step: string | undefined;
    return () => {
      const { messages: now } = controller.getState();
      if (now !== messages) step = newestStep((messages = now));
      return step;
    };
  }, [controller]);
  return useSyncExternalStore(subscribe, read, read);
}

export function useTaskChat(chatId: string, expanded = false): TaskChatView {
  const controller = useAttachedTask(chatId);
  const state = useControllerState(controller);
  const all = useNativeThreadMessages(state);
  const bounded = useMemo(() => latestMessages(all, expanded ? all.length : undefined), [all, expanded]);
  const pendingToolIds = useMemo(() => pendingCalls(state), [state]);
  const cache = useMemo(() => new TurnCache(), []);
  const turns = useMemo(() => chatTurns(all, state, cache), [all, state, cache]);
  const agents = useMemo(
    () => [...turns.turns.values()].some((turn) => turn.children.some((child) => child.call)),
    [turns],
  );
  const adapterId = state.chatConfig?.adapterId;
  const known = useAgentWorld(chatId, state.backgroundTasks, agents, sessionRuns(state), adapterId);
  const world = useMemo(() => ({ ...known, over: overCalls(turns) }), [known, turns]);

  return {
    messages: bounded.shown,
    hiddenCount: bounded.hiddenCount,
    hasEarlier: controller.liveHistory.hasMore,
    loadEarlier: () => controller.loadEarlierLive(),
    loadState: state.loadState,
    retry: () => controller.refresh(),
    pendingToolIds,
    state,
    world,
  };
}
