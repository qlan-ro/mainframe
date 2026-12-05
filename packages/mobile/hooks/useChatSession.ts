import type { QuestionAnswers } from '../components/chat/AskUserQuestionCard';
import { useEffect, useCallback, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { ControlResponse, ControlUpdate, DisplayMessage, PermissionOption } from '@qlan-ro/mainframe-types';
import { daemonClient } from '../lib/daemon-client';
import { interruptChat } from '../lib/api';
import { detachChatSession, getChatSession } from '../lib/acp/sessions';
import { ChatLoad } from '../lib/chat-load';
import { pickOptionId } from '../lib/acp/gate';
import { useChatsStore } from '../store/chats';
import { DRAFT_CHAT_ID } from '../store/draft-session';
import { usePendingSendsStore, type PendingSend } from '../store/pending-sends';
import { mergePendingSends } from '../lib/pending-sends';

const EMPTY_MESSAGES: DisplayMessage[] = [];
const NO_PENDING: PendingSend[] = [];

export type RespondToPermission = (
  behavior: 'allow' | 'deny',
  alwaysAllow?: ControlUpdate[],
  overrideInput?: Record<string, unknown>,
  message?: string,
  executionMode?: string,
  clearContext?: boolean,
  questionAnswers?: QuestionAnswers,
) => void;

export function useChatSession(chatId: string) {
  // A draft ('new') has no daemon chat yet — skip all resume/attach work.
  const isDraft = chatId === DRAFT_CHAT_ID;
  const adapterId = useChatsStore((s) => s.chats.find((c) => c.id === chatId)?.adapterId);
  const { messages, gate, runState, historyLoaded, history } = useChatsStore(
    useShallow((s) => ({
      messages: s.messages.get(chatId) ?? EMPTY_MESSAGES,
      gate: s.pendingPermissions.get(chatId) ?? null,
      runState: s.runStates.get(chatId) ?? null,
      historyLoaded: s.historyLoaded.has(chatId),
      history: s.history.get(chatId),
    })),
  );

  const pending = usePendingSendsStore((s) => s.byChat.get(chatId)) ?? NO_PENDING;
  const merged = useMemo(() => mergePendingSends(chatId, messages, pending), [chatId, messages, pending]);

  // Sends the transcript now carries no longer need their optimistic copy.
  useEffect(() => {
    if (merged.settledIds.length > 0) usePendingSendsStore.getState().remove(chatId, merged.settledIds);
  }, [chatId, merged.settledIds]);

  const [loadError, setLoadError] = useState<string | null>(null);
  const loadRef = useRef<ChatLoad | null>(null);

  useEffect(() => {
    if (isDraft || !adapterId) return;
    setLoadError(null);
    // Opening: the transcript is requested and the facade session attached (see ChatLoad for the order);
    // a failed attach or replay surfaces as `loadError`, which a later successful attach clears.
    const load = new ChatLoad(chatId, adapterId, {
      setError: setLoadError,
      hasContent: () => {
        const s = useChatsStore.getState();
        return s.historyLoaded.has(chatId) || (s.messages.get(chatId)?.length ?? 0) > 0;
      },
    });
    loadRef.current = load;
    void load.open();
    const unsubConnection = daemonClient.onConnectionChange((connected) => {
      if (connected) void load.reattach();
    });
    return () => {
      unsubConnection();
      load.dispose();
      loadRef.current = null;
      detachChatSession(chatId);
    };
  }, [chatId, adapterId, isDraft]);

  // A replay that lands on its own (gap or resync after a reconnect) also settles a shown error.
  useEffect(() => {
    if (historyLoaded) setLoadError(null);
  }, [historyLoaded]);

  const retryLoad = useCallback(() => {
    void loadRef.current?.retry();
  }, []);

  const answer = useCallback(
    (response: ControlResponse, optionId: string) => {
      try {
        getChatSession(chatId).answerGate(response, optionId);
      } catch (err) {
        console.warn('[useChatSession] gate answer failed', err);
      }
    },
    [chatId],
  );

  /** Loads one older page (or everything down to `untilItemId`); a failure is already in `history.error`. */
  const loadOlder = useCallback(
    (untilItemId?: string) =>
      getChatSession(chatId)
        .loadOlder(untilItemId)
        .catch(() => false),
    [chatId],
  );

  /** Behavior-shaped answer from the rich cards (Plan, AskUserQuestion) and the legacy triad. */
  const respondToPermission = useCallback<RespondToPermission>(
    (behavior, alwaysAllow, overrideInput, message, executionMode, clearContext, questionAnswers) => {
      if (!gate) return;
      const { request } = gate;
      answer(
        {
          requestId: request.requestId,
          toolUseId: request.toolUseId,
          toolName: request.toolName,
          behavior,
          updatedInput: overrideInput ?? request.input,
          updatedPermissions: alwaysAllow,
          message,
          executionMode: executionMode as ControlResponse['executionMode'],
          clearContext,
          ...(questionAnswers && { questionAnswers }),
        },
        pickOptionId(gate.options, behavior, (alwaysAllow?.length ?? 0) > 0),
      );
    },
    [gate, answer],
  );

  /** An offered option was tapped: its kind decides allow/deny, its id rides the plain half verbatim. */
  const selectPermissionOption = useCallback(
    (option: PermissionOption) => {
      if (!gate) return;
      const { request } = gate;
      const allow = option.kind === 'allow_once' || option.kind === 'allow_always';
      answer(
        {
          requestId: request.requestId,
          toolUseId: request.toolUseId,
          toolName: request.toolName,
          behavior: allow ? 'allow' : 'deny',
          updatedInput: request.input,
          updatedPermissions: option.kind === 'allow_always' ? request.suggestions : undefined,
        },
        option.optionId,
      );
    },
    [gate, answer],
  );

  // Only an empty, unloaded chat has nothing to show instead of the error.
  const showLoadError = !isDraft && loadError !== null && !historyLoaded && merged.messages.length === 0;

  return {
    messages: merged.messages,
    messagesLoading: !isDraft && !historyLoaded && merged.messages.length === 0 && !showLoadError,
    loadError: showLoadError ? loadError : null,
    retryLoad,
    history,
    loadOlder,
    isWorking: runState === 'running',
    pendingPermission: gate?.request ?? null,
    pendingToolItemId: gate?.itemId,
    pendingOptions: gate?.options ?? null,
    respondToPermission,
    selectPermissionOption,
  };
}

export function useChatInterrupt(chatId: string) {
  return useCallback(() => {
    interruptChat(chatId).catch((err) => console.warn('[useChatSession] interrupt failed', err));
  }, [chatId]);
}
